import * as THREE from 'three';
import { commitInstances } from './common';
import { ITEM_IDS, type ItemId } from '../data/items';
import type { Look, LookPart } from '../data/looks';
import { PLAYER } from '../data/player';
import { disposeAccessory, makeGlasses, makeHat, type Accessory } from './accessories';
import type { ModelKey, Models } from './assets';
import { ITEM_HEIGHT, itemGeometry, itemMaterial } from './props';

/** Characters are scaled up from Kenney's size so they read at our camera distance. */
const SCALE = 1.7;
/**
 * Where each part's colour lives in the Kenney mini-characters palette (colormap.png): a 32 px strip at
 * x, rows y0..y1 (glTF counts texture rows from the top). Recolouring a part repaints its strip in a
 * character's own copy of the palette, keeping each pixel's shade so the gradients survive.
 */
const PALETTE_STRIPS: Readonly<Record<LookPart, { x: number; y0: number; y1: number }>> = {
  shirt: { x: 96, y0: 256, y1: 384 },
  pants: { x: 352, y0: 256, y1: 384 },
  shoes: { x: 160, y0: 256, y1: 384 },
  skin: { x: 416, y0: 384, y1: 512 },
  hair: { x: 32, y0: 384, y1: 512 },
};
const STRIP_W = 32;
/**
 * Where hats and glasses go on the head, in the head bone's space (measured from the mini characters' head):
 * accessories are built for a head 0.6 wide, this one is 0.454; hats a little smaller again, as they sit on
 * the hair rather than the head.
 */
const HEAD = { scale: 0.454 / 0.6, hatScale: 0.6, top: 0.27, eyes: 0.15, face: 0.172 } as const;

/** Most items drawn on a back; anything past this is implied. */
const MAX_SHOWN = 24;
/** The carried stack's size relative to the items' own. */
const STACK_SCALE = 1.3;
/**
 * Speed (tiles/s) each animation is made for. Clips play at about their own pace, nudged by how fast the
 * character really moves: playing the short sprint cycle much faster looks like vibrating.
 */
const PACE = { walk: 2, sprint: PLAYER.speed } as const;

/**
 * A Kenney mini character: idle / walk / sprint animations, turning smoothly to face where it's going,
 * with its carried stack piled on its back and swaying as it walks.
 */
export class Character {
  readonly root = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<'idle' | 'walk' | 'sprint', THREE.AnimationAction>;
  private current: THREE.AnimationAction;
  private readonly stack = new THREE.Group();
  private readonly stackMeshes = new Map<ItemId, THREE.InstancedMesh>();
  private stackHeight = 0;
  private readonly m = new THREE.Matrix4();
  private heading = 0;
  private lean = 0;
  /** The stack and lean last laid out: a character standing still with the same load skips the work. */
  private shownStack: ItemId[] = [];
  private shownLean = NaN;
  private lastX = NaN;
  private lastZ = NaN;
  private smoothSpeed = 0;
  /** Seconds since the last squash (picking something up), for a quick springy bounce. */
  private squashAge = Infinity;
  private readonly model: THREE.Object3D;
  /** The shared palette material this character came with, and its own recoloured copy (setLook). */
  private baseMaterial?: THREE.MeshStandardMaterial;
  private lookMaterial?: THREE.MeshStandardMaterial;
  /** The hat and glasses on the head (setLook), if any. */
  private accessories: Accessory[] = [];

  constructor(models: Models, key: ModelKey) {
    const model = models.get(key);
    this.model = model;
    model.scale.setScalar(SCALE);
    this.root.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    const clip = (name: string) => {
      const c = models.clips(key).find((a) => a.name === name);
      if (!c) throw new Error(`${key} has no '${name}' animation`);
      return this.mixer.clipAction(c);
    };
    this.actions = { idle: clip('idle'), walk: clip('walk'), sprint: clip('sprint') };
    this.current = this.actions.idle;
    this.current.play();
    // On the back, just above the waist.
    this.stack.position.set(0, 0.55, -0.42);
    this.stack.scale.setScalar(STACK_SCALE);
    this.root.add(this.stack);
    // Every item's stack mesh up front, so the first pick-up of a new kind adds no new object to the scene.
    for (const item of ITEM_IDS) this.stackMesh(item);
  }

  /**
   * Dresses the character: its own copy of the palette with each part's strip repainted (other
   * characters, which share the original, are untouched).
   */
  setLook(look: Look): void {
    const skinned: THREE.SkinnedMesh[] = [];
    this.model.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh);
    });
    const first = skinned[0];
    if (!first) return;
    this.baseMaterial ??= first.material as THREE.MeshStandardMaterial;
    const image = this.baseMaterial.map?.image as CanvasImageSource & { width: number; height: number };
    if (!image) return;
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(image, 0, 0);
    const scale = image.width / 512;
    for (const part of Object.keys(PALETTE_STRIPS) as LookPart[]) {
      const strip = PALETTE_STRIPS[part];
      const x = Math.round(strip.x * scale);
      const y = Math.round(strip.y0 * scale);
      const w = Math.round(STRIP_W * scale);
      const h = Math.round((strip.y1 - strip.y0) * scale);
      const px = g.getImageData(x, y, w, h);
      const d = px.data;
      // The strip's average brightness, so each pixel keeps how much lighter or darker than it it was.
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += luma(d[i]!, d[i + 1]!, d[i + 2]!);
      const mean = Math.max(1, sum / (d.length / 4));
      const c = new THREE.Color(look[part]);
      const [r, gr, b] = [c.r * 255, c.g * 255, c.b * 255];
      for (let i = 0; i < d.length; i += 4) {
        const k = THREE.MathUtils.clamp(luma(d[i]!, d[i + 1]!, d[i + 2]!) / mean, 0.6, 1.35);
        d[i] = Math.min(255, r * k);
        d[i + 1] = Math.min(255, gr * k);
        d[i + 2] = Math.min(255, b * k);
      }
      g.putImageData(px, x, y);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = this.baseMaterial.map!.magFilter;
    map.minFilter = this.baseMaterial.map!.minFilter;
    const old = this.lookMaterial;
    this.lookMaterial = this.baseMaterial.clone();
    this.lookMaterial.map = map;
    for (const mesh of skinned) mesh.material = this.lookMaterial;
    old?.map?.dispose();
    old?.dispose();
    this.dress(look);
  }

  /** Puts the look's hat and glasses on the head bone, replacing any from before. */
  private dress(look: Look): void {
    for (const a of this.accessories) disposeAccessory(a);
    this.accessories = [];
    const head = this.model.getObjectByName('head');
    if (!head) return;
    const hat = makeHat(look.hat, look.hatColor);
    hat.group.position.set(0, HEAD.top, 0);
    const glasses = makeGlasses(look.glasses);
    glasses.group.position.set(0, HEAD.eyes, HEAD.face);
    hat.group.scale.setScalar(HEAD.hatScale);
    glasses.group.scale.setScalar(HEAD.scale);
    for (const a of [hat, glasses]) {
      head.add(a.group);
      this.accessories.push(a);
    }
  }

  /** Moves to (x, z) this frame; facing and animation follow from the movement. */
  update(dt: number, x: number, z: number, stack: readonly ItemId[]): void {
    const dx = Number.isNaN(this.lastX) ? 0 : x - this.lastX;
    const dz = Number.isNaN(this.lastZ) ? 0 : z - this.lastZ;
    this.lastX = x;
    this.lastZ = z;
    this.root.position.set(x, 0, z);
    const speed = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
    const k = 1 - Math.exp(-12 * dt);
    this.smoothSpeed += (speed - this.smoothSpeed) * k;

    if (speed > 0.2) {
      const target = Math.atan2(dx, dz);
      let diff = target - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.heading += diff * (1 - Math.exp(-14 * dt));
    }
    this.root.rotation.y = this.heading;

    const next = this.smoothSpeed < 0.3 ? this.actions.idle : this.smoothSpeed < 3 ? this.actions.walk : this.actions.sprint;
    if (next !== this.current) {
      next.reset().play();
      next.crossFadeFrom(this.current, 0.15, false);
      this.current = next;
    }
    if (next !== this.actions.idle) {
      const pace = next === this.actions.walk ? PACE.walk : PACE.sprint;
      next.timeScale = THREE.MathUtils.clamp(this.smoothSpeed / pace, 0.75, 1.1);
    }
    this.mixer.update(dt);
    for (const a of this.accessories) if (a.spinner) a.spinner.rotation.y += dt * 9;
    this.squashAge += dt;
    // A damped spring: squat and widen, then bounce back.
    const wobble = this.squashAge < 0.35 ? Math.sin((this.squashAge / 0.35) * Math.PI * 2) * (1 - this.squashAge / 0.35) * 0.12 : 0;
    this.model.scale.set(SCALE * (1 + wobble * 0.6), SCALE * (1 - wobble), SCALE * (1 + wobble * 0.6));
    // The stack jiggles too, a touch more than the body.
    this.stack.scale.set(STACK_SCALE * (1 + wobble * 0.8), STACK_SCALE * (1 - wobble * 1.4), STACK_SCALE * (1 + wobble * 0.8));

    // The stack leans back as the character speeds up and forward as it stops.
    const accel = speed - this.smoothSpeed;
    this.lean += (THREE.MathUtils.clamp(accel * 0.08, -0.25, 0.25) - this.lean) * (1 - Math.exp(-8 * dt));
    this.showStack(stack);
  }

  /** Running speed in tiles per second, smoothed. */
  get speed(): number {
    return this.smoothSpeed;
  }

  /** A quick springy squash, when something lands on the stack. */
  squash(): void {
    if (this.squashAge > 0.15) this.squashAge = 0;
  }

  /** Where items fly to when picked up: the top of the stack. */
  stackTop(out: THREE.Vector3): THREE.Vector3 {
    out.set(0, this.stackHeight + 0.15, 0);
    return this.stack.localToWorld(out);
  }

  /**
   * Lays the carried items out on the back: one instanced mesh per item type (so a stack costs a draw
   * call or two however tall it is), each item shifted a little more by the lean the higher it sits.
   */
  private showStack(stack: readonly ItemId[]): void {
    const shown = stack.slice(0, MAX_SHOWN);
    if (Math.abs(this.lean - this.shownLean) < 1e-3 && sameItems(shown, this.shownStack)) return;
    this.shownStack = shown;
    this.shownLean = this.lean;
    const counts = new Map<ItemId, number>();
    let y = 0;
    shown.forEach((item, i) => {
      const mesh = this.stackMesh(item);
      const n = counts.get(item) ?? 0;
      const turn = item === 'scrap' ? (i % 3) * 0.3 - 0.3 : i % 2 === 0 ? 0 : 0.18;
      this.m.makeRotationY(turn).setPosition(0, y + ITEM_HEIGHT[item] / 2, -this.lean * i * 0.04);
      mesh.setMatrixAt(n, this.m);
      counts.set(item, n + 1);
      y += ITEM_HEIGHT[item];
    });
    this.stackHeight = y;
    for (const [item, mesh] of this.stackMeshes) {
      commitInstances(mesh, counts.get(item) ?? 0);
    }
  }

  private stackMesh(item: ItemId): THREE.InstancedMesh {
    let mesh = this.stackMeshes.get(item);
    if (!mesh) {
      mesh = new THREE.InstancedMesh(itemGeometry(item), itemMaterial(item), MAX_SHOWN);
      // On the character's back, inside its own shadow: none of its own.
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      this.stackMeshes.set(item, mesh);
      this.stack.add(mesh);
    }
    return mesh;
  }
}

/** Perceived brightness of a colour (0..255). */
function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function sameItems(a: readonly ItemId[], b: readonly ItemId[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
