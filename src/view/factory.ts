import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { businessLevel, LINE_OUTPUT } from '../data/balance';
import { PRODUCTS } from '../data/items';
import { itemName, money, t } from '../i18n';
import type { Simulation } from '../sim/simulation';
import type { FactoryDef, LineDef } from '../sim/stations';
import { batchTicks, lineStatus, missingInput, nextUnbuiltLine } from '../sim/systems/manufacturing';
import { fitToFootprint, type Models } from './assets';
import type { Puffs } from './fx';
import type { Label, LabelMaker } from './labels';
import { lamp, LAMP_COLORS, mat, PadProp, PileProp, RingGauge, setText } from './props';
import { centre, padTitle, type View } from './common';

const WALL = 0x5c6283;
const STRIPE = 0xf2a13b;
const FLOOR = 0x9aa0ad;
/** Full walls are this tall; the two facing the camera stay low so the lines inside show. */
const TALL = 2.4;
const LOW = 0.6;
const THICK = 0.2;
/** How long a newly built line takes to pop into place. */
const POP_S = 0.5;
/** Output pallets: their width, and the gap left between them and the wall. */
const PALLET_W = 0.55;
const PALLET_GAP = 0.03;

interface LineParts {
  def: LineDef;
  machine: THREE.Group;
  ghost: THREE.Object3D;
  lamp: THREE.Mesh;
  ring: RingGauge;
  /** What the line is making, over the machine. */
  name: Label;
  pile: PileProp;
  mixer?: THREE.AnimationMixer;
  action?: THREE.AnimationAction;
  arm?: THREE.Object3D;
  /** Seconds since it was built, for the pop-in; Infinity when it was built before the view started. */
  builtAge: number;
  wasBuilt: boolean;
}

/**
 * The factory: an open-topped hall seen over its low front and side walls, with one machine per line
 * slot. Unbuilt slots are numbered spots on the floor; a bought line pops in with a puff. Working
 * machines move (stamping pistons on odd slots, swinging robot arms on even ones), with a status lamp, a
 * progress ring and the product's name over each, and finished products stack on pallets in the hatches
 * of the bay-side wall.
 */
export class FactoryView implements View {
  private readonly title: Label;
  private readonly buildPad: THREE.Object3D;
  private readonly buildLabel: Label;
  private readonly lines: LineParts[] = [];
  private primed = false;

  constructor(scene: THREE.Object3D, models: Models, labels: LabelMaker, private readonly def: FactoryDef, private readonly puffs: Puffs) {
    const { x, y, w, h } = def.rect;
    scene.add(hall(x, y, w, h));
    const chimney = fitToFootprint(models.get('chimney'), 1.1);
    chimney.position.add(new THREE.Vector3(x + 0.6, 0, y + 0.6));
    const screen = fitToFootprint(models.get('screen'), 1.2);
    screen.position.add(new THREE.Vector3(x + w / 2 + 0.6, 1.1, y + THICK + 0.25));
    scene.add(chimney, screen);
    this.title = labels.add('area-title');
    // Well above the front wall, so it sits clear of the line plates inside and the pads behind.
    this.title.at.set(x + w / 2, 2.6, y + h + 0.4);

    def.lines.forEach((line, i) => {
      const z = line.output.y + line.output.h / 2;
      const spot = new THREE.Vector3(x + w / 2 + 0.2, 0.12, z);
      const machine = new THREE.Group();
      machine.add(fitToFootprint(models.get('pressMachine'), 1.3));
      machine.rotation.y = -Math.PI / 2;
      machine.position.copy(spot);
      const parts: Partial<LineParts> = {};
      if (i % 2 === 0) {
        // The press: a piston stamping on top.
        const piston = fitToFootprint(models.get('piston'), 0.9);
        piston.position.y += 1.3;
        machine.add(piston);
        const mixer = new THREE.AnimationMixer(piston);
        const clip = models.clips('piston').find((c) => c.name === 'toggle');
        if (clip) {
          parts.mixer = mixer;
          parts.action = mixer.clipAction(clip);
        }
        // The clip moves the piston's arm and top; the machine and the piston's base stand still: one mesh.
        const moving = new Set(clip?.tracks.map((track) => track.name.split('.')[0]) ?? []);
        mergeInto(machine, meshesUnder(machine).filter((m) => !moving.has(m.name)));
      } else {
        // The can line: a robot arm beside the machine.
        const arm = fitToFootprint(models.get('robotArm'), 0.8);
        arm.position.set(0, 0, 0.95);
        machine.add(arm);
        parts.arm = arm.getObjectByName('element-b') ?? arm;
        // Nine parts, only one joint moving: draw the swinging part (with the claws it carries) as one mesh
        // and the machine with the arm's base as another.
        if (parts.arm !== arm) {
          const swinging = meshesUnder(parts.arm);
          const fixed = meshesUnder(machine).filter((m) => !swinging.includes(m));
          mergeInto(parts.arm, swinging);
          mergeInto(machine, fixed);
        }
      }
      const ghost = new PadProp(1.6, 1.6, String(i + 1), 0x6b6f8a).root;
      ghost.position.set(spot.x, 0.14, spot.z);
      const l = lamp();
      l.position.set(spot.x, 2.1, z);
      const ring = new RingGauge(0x5cc84a, 0.7);
      ring.root.position.set(spot.x, 2.6, z);
      const name = labels.add('line-name');
      name.at.set(spot.x, 1.75, z);
      // A narrow pallet flush against the outside of the wall (never through it, which flickers), so the
      // worker collecting from the spot stands beside it rather than in it.
      const pile = new PileProp(PRODUCTS, LINE_OUTPUT, PALLET_W);
      pile.root.position.copy(centre(line.output)).setX(line.output.x + PALLET_GAP + PALLET_W / 2);
      scene.add(machine, ghost, l, ring.root, pile.root);
      this.lines.push({ def: line, machine, ghost, lamp: l, ring, name, pile, builtAge: Infinity, wasBuilt: false, ...parts });
    });

    this.buildPad = new PadProp(def.zones.build.w, def.zones.build.h, '⚒', 0x3a7bd5).placeOn(def.zones.build).root;
    scene.add(this.buildPad);
    this.buildLabel = labels.add('pad-title');
    this.buildLabel.at.copy(centre(def.zones.build, 0.7));
  }

  update(sim: Simulation, dt: number, timeMs: number, camera: THREE.Camera): void {
    const { state, binDefs } = sim;
    const built = this.def.lines.filter((l) => state.lines[l.id]!.built).length;
    setText(this.title, t('factory.title', { built, total: this.def.lines.length }));

    for (const parts of this.lines) {
      const line = parts.def;
      const st = state.lines[line.id]!;
      const status = lineStatus(st, binDefs, state.bins);
      // Lines built before the game started just stand there; new ones pop in with a puff.
      if (st.built && !parts.wasBuilt && this.primed) {
        parts.builtAge = 0;
        this.puffs.burst(parts.machine.position, 8, 0.6);
      }
      parts.wasBuilt = st.built;
      parts.builtAge += dt;
      parts.machine.visible = st.built;
      parts.ghost.visible = !st.built;
      const pop = Math.min(1, parts.builtAge / POP_S);
      // Overshoot a little, then settle.
      parts.machine.scale.setScalar(pop < 1 ? Math.sin(pop * Math.PI * 0.75) / Math.sin(Math.PI * 0.75) : 1);

      const working = status === 'processing';
      if (parts.action) {
        if (working && !parts.action.isRunning()) parts.action.play();
        parts.action.paused = !working;
        parts.mixer!.update(dt);
      }
      if (parts.arm) parts.arm.rotation.y = working ? Math.sin(timeMs / 300) * 0.9 : parts.arm.rotation.y * 0.9;
      parts.machine.position.y = 0.12 + (working ? Math.abs(Math.sin(timeMs / 70)) * 0.02 : 0);

      parts.lamp.visible = st.built;
      if (status !== 'unbuilt') (parts.lamp.material as THREE.MeshBasicMaterial).color.setHex(LAMP_COLORS[status]);
      parts.ring.set(working ? (st.progress + sim.alpha) / batchTicks(this.def, st, state) : undefined);
      parts.ring.face(camera);
      parts.pile.root.visible = st.built;
      parts.pile.show(st.outItem ? { [st.outItem]: st.out } : {});
      const missing = status === 'starved' ? missingInput(st.product, binDefs, state.bins) : undefined;
      const old = st.out > 0 && st.outItem && st.outItem !== st.product ? st.outItem : undefined;
      const problem = old
        ? t('station.collect', { item: itemName(old) })
        : status === 'blocked'
          ? t('station.outputFull')
          : missing
            ? t('station.needs', { item: itemName(missing) })
            : '';
      // One label per line, so four lines don't pile up a dozen: what it makes, or what's wrong in red.
      setText(parts.name, st.built ? problem || itemName(st.product) : '');
      parts.name.el.classList.toggle('warn', problem !== '');
    }

    this.primed = true;
    const next = nextUnbuiltLine(this.def, state);
    this.buildPad.visible = next !== undefined;
    if (!next) {
      setText(this.buildLabel, '');
      return;
    }
    const locked = next.requiresLevel !== undefined && businessLevel(state.earned) < next.requiresLevel;
    padTitle(
      this.buildLabel,
      t('build.line', { n: this.def.lines.indexOf(next) + 1 }),
      locked ? t('locked.level', { level: next.requiresLevel! }) : money(next.buildCost - (state.buildPaid[next.id] ?? 0)),
      locked,
    );
  }

  /** Where items from a bin enter a line's machine, for flying-item effects. */
  machinePoint(lineId: string): THREE.Vector3 | undefined {
    const parts = this.lines.find((p) => p.def.id === lineId);
    return parts?.machine.position.clone().setY(1.2);
  }

  /** The pallet a line's products stack on. */
  outputPoint(lineId: string): THREE.Vector3 | undefined {
    return this.lines.find((p) => p.def.id === lineId)?.pile.root.position.clone().setY(0.4);
  }
}

/** Every mesh under `root` (itself included), skipping ones already merged away. */
function meshesUnder(root: THREE.Object3D): THREE.Mesh[] {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && !Array.isArray(o.material) && o.layers.isEnabled(0)) list.push(o);
  });
  return list;
}

/** A render layer no camera looks at: parts moved here stay in the tree (joints, animation) but aren't drawn. */
const MERGED_AWAY = 31;

/**
 * Draws `sources` as one mesh per material, a child of `target` (so it moves with it), and stops drawing
 * the originals by moving them to a layer no camera renders. The node tree is left as it is, so joints
 * keep turning whatever hangs off them. Cuts a model's draw calls (and its shadow ones) to one or two.
 */
function mergeInto(target: THREE.Object3D, sources: readonly THREE.Mesh[]): void {
  if (sources.length < 2) return;
  target.updateWorldMatrix(true, true);
  const toTarget = target.matrixWorld.clone().invert();
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const m of sources) {
    let g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toTarget, m.matrixWorld));
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position!.count * 2), 2));
    const material = m.material as THREE.Material;
    byMaterial.set(material, [...(byMaterial.get(material) ?? []), g]);
    m.layers.set(MERGED_AWAY);
  }
  for (const [material, list] of byMaterial) {
    const merged = new THREE.Mesh(mergeGeometries(list)!, material);
    merged.castShadow = true;
    merged.receiveShadow = true;
    target.add(merged);
  }
}

/**
 * The hall: floor, tall back and west walls with an orange band, low front and bay-side walls and corner
 * posts. Merged into three meshes (walls, stripe, floor).
 */
function hall(x: number, y: number, w: number, h: number): THREE.Object3D {
  const walls: THREE.BufferGeometry[] = [];
  const stripes: THREE.BufferGeometry[] = [];
  const box = (list: THREE.BufferGeometry[], cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) =>
    list.push(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz));
  // Back (north) and west walls, full height, with a band.
  box(walls, x + w / 2, TALL / 2, y + THICK / 2, w, TALL, THICK);
  box(walls, x + THICK / 2, TALL / 2, y + h / 2, THICK, TALL, h);
  box(stripes, x + w / 2, TALL - 0.5, y + THICK + 0.01, w - THICK * 2, 0.18, 0.02);
  box(stripes, x + THICK + 0.01, TALL - 0.5, y + h / 2, 0.02, 0.18, h - THICK * 2);
  // Low front (south) and bay-side (east) walls.
  box(walls, x + w / 2, LOW / 2, y + h - THICK / 2, w, LOW, THICK);
  box(walls, x + w - THICK / 2, LOW / 2, y + h / 2, THICK, LOW, h);
  box(stripes, x + w / 2, LOW + 0.03, y + h - THICK / 2, w, 0.06, THICK + 0.02);
  box(stripes, x + w - THICK / 2, LOW + 0.03, y + h / 2, THICK + 0.02, 0.06, h);
  // Corner posts frame the open hall.
  for (const [px, pz] of [[x + w - 0.15, y + h - 0.15], [x + w - 0.15, y + 0.15], [x + 0.15, y + h - 0.15]] as const) {
    box(walls, px, TALL / 2, pz, 0.3, TALL, 0.3);
  }

  const group = new THREE.Group();
  // Lifted a hair off the ground, so its bottom face never shares a plane with the ground, and its edges tucked
  // halfway into the walls, so its sides never share a plane with the walls' outer faces (both flickered).
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(w - THICK, 0.12, h - THICK).translate(x + w / 2, 0.07, y + h / 2),
    mat(FLOOR),
  );
  floor.receiveShadow = true;
  for (const [list, color] of [[walls, WALL], [stripes, STRIPE]] as const) {
    const m = new THREE.Mesh(mergeGeometries(list)!, mat(color));
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  return group.add(floor);
}
