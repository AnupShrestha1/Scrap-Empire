// The main menu's own stage, drawn instead of the yard while the menu is up (like Cannon Catch Brainrot's): a little
// scrapyard island floating in the sky. The player stands in the middle with a stack of iron on their back, a
// scrap pile, a full storage bin, crates and a lamp around them, the garbage truck parked behind, and clouds
// drifting below. The island turns slowly; a fixed camera frames it into the room the menu leaves (right of the
// buttons, or between the title and the buttons on a tall phone).
import * as THREE from 'three';
import type { Look } from '../data/looks';
import { bakedModel, fitToFootprint, type ModelKey, type Models } from './assets';
import { Character } from './character';
import { BinProp, lampPost } from './props';

const lambert = (color: number, flat = false) => new THREE.MeshLambertMaterial({ color, flatShading: flat });

/** A vertical sky gradient: deep blue overhead, pale haze at the horizon, warm light below it. */
function skyTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#2f7fe0');
  grad.addColorStop(0.4, '#5fb4f5');
  grad.addColorStop(0.66, '#bfe6ff');
  grad.addColorStop(0.8, '#fff0d4');
  grad.addColorStop(1, '#ffd9a8');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A floating island: a sandy yard on top with a concrete slab, over a jagged rock cone. */
function island(radius: number): THREE.Group {
  const g = new THREE.Group();
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.03, 0.4, 36), lambert(0xe9c98f));
  cap.position.y = -0.2;
  const lip = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.03, radius * 0.96, 0.35, 36), lambert(0xc99a62));
  lip.position.y = -0.57;
  const under = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.96, radius * 1.2, 9), lambert(0x9c6f48, true));
  under.rotation.x = Math.PI;
  under.position.y = -0.75 - radius * 0.6;
  const chunk = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.4, radius * 0.7, 7), lambert(0x7f5a3a, true));
  chunk.rotation.x = Math.PI;
  chunk.position.set(radius * 0.4, -radius * 1.1, radius * 0.15);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.9, 0.06, radius * 0.9), lambert(0x9a9ea6));
  slab.position.set(radius * 0.18, 0.03, 0.2);
  g.add(cap, lip, under, chunk, slab);
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  return g;
}

/** A puffy low-poly cloud. */
function cloud(scale: number): THREE.Group {
  const g = new THREE.Group();
  const white = lambert(0xffffff, true);
  for (const [x, y, r] of [
    [0, 0, 1],
    [1.1, -0.15, 0.75],
    [-1.05, -0.2, 0.7],
    [0.4, 0.45, 0.65],
  ] as const) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), white);
    puff.position.set(x, y, 0);
    g.add(puff);
  }
  g.scale.setScalar(scale);
  return g;
}

export class MenuScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 300);
  private readonly turntable = new THREE.Group();
  private readonly player: Character;
  private readonly clouds: { obj: THREE.Object3D; speed: number }[] = [];
  private time = 0;

  constructor(models: Models, look: Look) {
    this.scene.background = skyTexture();
    this.scene.add(new THREE.HemisphereLight(0xdff1ff, 0xc9a274, 1.6));
    const sun = new THREE.DirectionalLight(0xfff2dc, 2.2);
    sun.position.set(6, 12, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 40 });
    this.scene.add(sun);

    this.turntable.add(island(5));
    // The player in the middle, facing the camera, with a stack of iron on their back.
    this.player = new Character(models, 'player');
    this.player.setLook(look);
    // A touch bigger than in the yard: they're the star of the title screen.
    this.player.root.scale.setScalar(1.4);
    this.turntable.add(this.player.root);

    const put = (key: ModelKey, size: number, x: number, z: number, turn = 0) => {
      const obj = fitToFootprint(models.get(key), size);
      obj.position.add(new THREE.Vector3(x, 0, z));
      obj.rotation.y = turn;
      obj.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
      });
      this.turntable.add(obj);
    };
    // A scrap pile to the left.
    put('engine', 1.3, -2.6, 0.2, 0.4);
    put('tyre', 1.0, -2.0, 1.4, 1.2);
    put('door', 1.2, -3.0, -1.0, -0.6);
    put('axle', 1.1, -1.7, -0.6, 2.1);
    put('plate', 0.8, -2.2, 2.3, 0.3);
    // A full iron bin to the right, crates and a lamp.
    const bin = new BinProp('iron');
    bin.fill(30);
    bin.root.position.set(2.4, 0, 0.9);
    bin.root.scale.setScalar(0.9);
    this.turntable.add(bin.root);
    put('crateLarge', 0.9, 2.9, -1.2, 0.3);
    put('crateSmall', 0.6, 2.1, -1.6, -0.4);
    const lamp = lampPost();
    lamp.position.set(-0.9, 0, -2.6);
    this.turntable.add(lamp);
    // The garbage truck parked at the back.
    const truck = bakedModel(models, 'supplierTruck', 3.4);
    truck.position.set(0.4, 0, -3.2);
    truck.rotation.y = Math.PI / 2;
    truck.castShadow = true;
    this.turntable.add(truck);
    this.scene.add(this.turntable);

    for (const [x, y, z, s, speed] of [
      [-12, -6, -10, 1.6, 0.35],
      [10, -8, -14, 2.2, 0.25],
      [-6, -9, -4, 1.3, 0.4],
      [14, -5, -20, 1.8, 0.2],
    ] as const) {
      const c = cloud(s);
      c.position.set(x, y, z);
      this.scene.add(c);
      this.clouds.push({ obj: c, speed });
    }
  }

  setLook(look: Look): void {
    this.player.setLook(look);
  }

  update(dt: number): void {
    this.time += dt;
    // A slow turn back and forth, so the yard shows off without the player ever turning away.
    this.turntable.rotation.y = Math.sin(this.time * 0.25) * 0.5;
    this.turntable.position.y = Math.sin(this.time * 0.8) * 0.08;
    this.player.update(dt, 0, 0.6, IRON_STACK);
    for (const c of this.clouds) {
      c.obj.position.x += c.speed * dt;
      if (c.obj.position.x > 16) c.obj.position.x = -16;
    }
  }

  /**
   * Frames the island into `room`, the part of the screen the menu leaves free (CSS pixels), sizing it to
   * fill most of that space.
   */
  render(renderer: THREE.WebGLRenderer, w: number, h: number, room: { x: number; y: number; w: number; h: number }): void {
    const cam = this.camera;
    const DIST = 22;
    /** The island and its props with a little air (world units), and the height they centre on. */
    const SUBJECT = 7.6;
    const MID = 0.8;
    const want = Math.max(60, Math.min(room.h * 0.95, room.w * 1.05));
    const fov = 2 * Math.atan((SUBJECT * h) / (2 * DIST * want));
    cam.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(fov), 12, 70);
    cam.aspect = w / h;
    cam.position.set(0, MID + 5, DIST);
    cam.lookAt(0, MID, 0);
    cam.setViewOffset(w, h, w / 2 - (room.x + room.w / 2), h / 2 - (room.y + room.h / 2), w, h);
    cam.updateProjectionMatrix();
    renderer.render(this.scene, cam);
  }

  dispose(): void {
    (this.scene.background as THREE.Texture | null)?.dispose();
    this.scene.clear();
  }
}

/** What the player carries on the menu's stage. */
const IRON_STACK = Array.from({ length: 7 }, () => 'iron' as const);
