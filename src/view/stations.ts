import * as THREE from 'three';
import { isMetal, isProduct, isShredderInput, ITEM_IDS, METALS } from '../data/items';
import { contractNeeds } from '../sim/systems/contracts';
import { monumentNeeds } from '../sim/systems/monument';
import { businessLevel, hireLevel, ORDERS, STAFF } from '../data/balance';
import { TRUCK_ROUTE } from '../data/layout';
import { requiredLevel, UPGRADES, upgradeCost, type UpgradeId } from '../data/upgrades';
import { itemName, money, t, withItemInText, type StringKey } from '../i18n';
import { binCapacity, metalUnlocked, unstorableMetal, nextExtractionMetal, nextSupplyIsSooner, processorCycleTicks } from '../sim/effective';
import type { Simulation } from '../sim/simulation';
import { secondsToTicks } from '../sim/state';
import type { BayDef, BinDef, CashPadDef, ProcessorDef, Rect, StaffHutDef, StationDef } from '../sim/stations';
import { currentObjective } from '../sim/systems/objectives';
import { workAreas, type StaffArea } from '../sim/systems/staff';
import { processorStatus } from '../sim/systems/processing';
import { bayTruckX, bayTruckY, SUPPLIER_TRUCK_Y, supplierTruckX } from '../sim/vehicles';
import { bakedModel, fitToFootprint, type Models } from './assets';
import { Character } from './character';
import { centre, padTitle, type View } from './common';
import { DockView, MonumentView } from './endgame';
import { FactoryView } from './factory';
import { showItem } from './itemIcons';
import type { Puffs } from './fx';
import type { Label, LabelMaker, Labels } from './labels';
import type { Reveal } from './reveal';
import { BinProp, booth, hazardStripes, lamp, LAMP_COLORS, PadProp, PileProp, RingGauge, setText } from './props';

/** How long a bin's "full" warning stays highlighted. */
const FLASH_MS = 1200;

export interface StationViews {
  views: View[];
  bins: Map<string, BinView>;
  shredders: Map<string, ShredderView>;
  bays: Map<string, BayView>;
  factory?: FactoryView;
  dock?: DockView;
  monument?: MonumentView;
}

/** One view per station, plus the supplier truck. */
export function createStationViews(
  world: THREE.Scene,
  models: Models,
  allLabels: Labels,
  stations: readonly StationDef[],
  smoke: Puffs,
  reveal: Reveal,
): StationViews {
  const out: StationViews = { views: [new SupplierTruckView(world, models, allLabels, smoke)], bins: new Map(), shredders: new Map(), bays: new Map() };
  const { views, bins } = out;
  for (const s of stations) {
    if (s.kind === 'dump') continue;
    // Each station lives in its own group, shown, teased or hidden by business level (reveal.ts), and
    // only updates while it's active.
    const scene = reveal.groupFor(s);
    const labels = allLabels.scoped(scene);
    const first = views.length;
    switch (s.kind) {
      case 'processor': {
        const view = new ShredderView(scene, models, labels, s);
        out.shredders.set(s.id, view);
        views.push(view);
        break;
      }
      case 'bin': {
        const view = new BinView(scene, labels, s);
        bins.set(s.id, view);
        views.push(view);
        break;
      }
      case 'cashPad':
        views.push(new CashPadView(scene, labels, s));
        break;
      case 'factory': {
        out.factory = new FactoryView(scene, models, labels, s, smoke);
        views.push(out.factory);
        // Behind the factory: the pad that opens the recipe card, shown once there's a line to choose for.
        const pad = new PadProp(s.zones.recipes.w, s.zones.recipes.h, '☰', 0x7b5cc8).placeOn(s.zones.recipes).root;
        scene.add(pad);
        const label = labels.add('pad-title');
        label.at.copy(centre(s.zones.recipes, 0.7));
        const factory = s;
        views.push({
          update(sim: Simulation): void {
            const any = factory.lines.some((l) => sim.state.lines[l.id]?.built);
            pad.visible = any;
            setText(label, any ? t('factory.recipes') : '');
          },
        });
        break;
      }
      case 'bay': {
        const view = new BayView(scene, models, labels, s, smoke);
        out.bays.set(s.id, view);
        views.push(view);
        break;
      }
      case 'outlet': {
        const stand = booth(0xe2534b);
        stand.position.copy(centre(s.rect)).add(new THREE.Vector3(0, 0, 1.3));
        stand.rotation.y = Math.PI;
        scene.add(new PadProp(s.zones.sell.w, s.zones.sell.h, '$', 0xc98a1e).placeOn(s.zones.sell).root, stand);
        break;
      }
      case 'staffHut':
        views.push(new StaffHutView(scene, models, labels, s));
        break;
      case 'dock':
        out.dock = new DockView(scene, models, labels, s);
        views.push(out.dock);
        break;
      case 'monument':
        out.monument = new MonumentView(scene, models, labels, s);
        views.push(out.monument);
        break;
      case 'dealer': {
        // A booth with a green awning; the gold pad in front buys every raw metal you carry.
        const stand = booth(0x2f8f57);
        stand.position.copy(centre(s.rect));
        const title = labels.add('area-title');
        title.at.copy(centre(s.rect, 2.4));
        title.el.textContent = t('dealer.title');
        const stock = labels.add('pad-title');
        stock.at.copy(centre(s.zones.stock, 0.7));
        stock.el.textContent = t('dealer.stock');
        scene.add(
          new PadProp(s.zones.sell.w, s.zones.sell.h, '$', 0xc98a1e).placeOn(s.zones.sell).root,
          new PadProp(s.zones.stock.w, s.zones.stock.h, '▦', 0xc98a1e).placeOn(s.zones.stock).root,
          stand,
        );
        break;
      }
    }
    for (let i = first; i < views.length; i++) {
      const view = views[i]!;
      views[i] = {
        update: (...args) => {
          if (reveal.isActive(s.id)) view.update(...args);
        },
      };
    }
  }
  return out;
}

/** How often a truck puffs exhaust while driving, and while parked with the engine running. */
const EXHAUST_S = { driving: 0.12, idle: 0.7 } as const;

/** Puffs exhaust from a truck's tail (its west end) now and then. */
class Exhaust {
  private wait = 0;

  constructor(private readonly smoke: Puffs) {}

  update(dt: number, tailX: number, z: number, driving: boolean): void {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = driving ? EXHAUST_S.driving : EXHAUST_S.idle;
    this.smoke.add(new THREE.Vector3(tailX - 0.1, 0.35, z + 0.4), driving ? 0.35 : 0.25, 0.9, 0.8);
  }
}

// ---------------------------------------------------------------------------------------------- trucks

class SupplierTruckView implements View {
  private readonly truck: THREE.Object3D;
  private readonly bubble: Label;
  private readonly exhaust: Exhaust;

  constructor(scene: THREE.Scene, models: Models, labels: Labels, smoke: Puffs) {
    this.exhaust = new Exhaust(smoke);
    this.truck = new THREE.Group().add(bakedModel(models, 'supplierTruck', TRUCK_ROUTE.length));
    // Nose east, towards the dump site.
    this.truck.rotation.y = Math.PI / 2;
    scene.add(this.truck);
    this.bubble = labels.add('bubble');
  }

  update(sim: Simulation, dt: number, timeMs: number): void {
    const truck = sim.state.truck;
    this.truck.visible = truck.phase !== 'away';
    const x = supplierTruckX(truck, sim.alpha) + TRUCK_ROUTE.length / 2;
    if (this.truck.visible) this.exhaust.update(dt, x - TRUCK_ROUTE.length / 2, SUPPLIER_TRUCK_Y, truck.phase === 'arriving' || truck.phase === 'leaving');
    this.truck.position.set(x, 0, SUPPLIER_TRUCK_Y);
    // It rocks while tipping its load.
    this.truck.rotation.z = truck.phase === 'unloading' ? Math.sin(timeMs / 90) * 0.015 : 0;
    this.bubble.at.set(x, 2.4, SUPPLIER_TRUCK_Y);
    setText(this.bubble, truck.phase === 'waiting' ? t('truck.yardFull') : '');
  }
}

/**
 * A loading bay lane: the buyer truck reverses in from the east gate and waits with an order bubble over
 * it (product, how many loaded, and a bar for its patience), then drives off.
 */
export class BayView implements View {
  private readonly truck: THREE.Object3D;
  private readonly bubble: Label;
  private readonly what: HTMLElement;
  private readonly pic: HTMLElement;
  private readonly patience: HTMLElement;
  private readonly exhaust: Exhaust;

  constructor(scene: THREE.Object3D, models: Models, labels: LabelMaker, private readonly def: BayDef, smoke: Puffs) {
    this.exhaust = new Exhaust(smoke);
    this.truck = new THREE.Group().add(bakedModel(models, 'buyerTruck', 3));
    this.truck.rotation.y = Math.PI / 2;
    scene.add(this.truck, new PadProp(def.zones.load.w, def.zones.load.h, '▶', 0xd9a62b).placeOn(def.zones.load).root);
    this.bubble = labels.add('bubble order');
    // The product's picture, then its name and how many are loaded.
    const row = document.createElement('span');
    row.className = 'order-row';
    this.pic = document.createElement('i');
    this.pic.className = 'item-pic';
    this.what = document.createElement('span');
    row.append(this.pic, this.what);
    const bar = document.createElement('i');
    bar.className = 'patience';
    this.patience = document.createElement('i');
    bar.append(this.patience);
    this.bubble.el.append(row, bar);
  }

  update(sim: Simulation, dt: number): void {
    const bay = sim.state.bays[this.def.id]!;
    this.truck.visible = bay.phase !== 'empty';
    const x = bayTruckX(this.def, bay, sim.alpha) + 1.5;
    this.truck.position.set(x, 0, bayTruckY(this.def));
    if (this.truck.visible) this.exhaust.update(dt, x - 1.5, bayTruckY(this.def), bay.phase === 'arriving' || bay.phase === 'leaving');
    this.bubble.at.set(x, 2.5, bayTruckY(this.def));
    const waiting = bay.phase === 'waiting' && bay.item !== null;
    this.bubble.visible = waiting;
    if (!waiting) return;
    showItem(this.pic, bay.item!);
    setText({ el: this.what }, `${itemName(bay.item!)} ${t('bay.waiting', { have: bay.have, want: bay.want })}`);
    const left = bay.timer / secondsToTicks(ORDERS.patienceS);
    this.patience.style.width = `${Math.round(left * 100)}%`;
    this.patience.classList.toggle('low', left < 0.3);
  }

  /** The truck's open back, where loaded products go. */
  get loadPoint(): THREE.Vector3 {
    return this.truck.position.clone().add(new THREE.Vector3(-1.2, 1.1, 0));
  }
}

// ---------------------------------------------------------------------------------------------- machines

/**
 * The shredder: rumbles and spins its side cogs while working, with a status lamp, a progress ring and
 * its output pallet.
 */
export class ShredderView implements View {
  private readonly body = new THREE.Group();
  private readonly cogs: THREE.Object3D[] = [];
  private readonly tray = new PileProp(METALS, 12, 0.6);
  private readonly lamp = lamp();
  private readonly ring = new RingGauge(0x5cc84a, 0.8);
  private readonly note: Label;
  /** A machine bought later: an empty plot with a build pad until then. */
  private readonly plot?: { pad: THREE.Object3D; label: Label };
  private readonly inputPad: THREE.Object3D;
  private wasBuilt: boolean | null = null;
  private popAge = Infinity;

  constructor(scene: THREE.Object3D, models: Models, labels: LabelMaker, private readonly def: ProcessorDef) {
    const machine = fitToFootprint(models.get('machine'), 2.1);
    const hopper = fitToFootprint(models.get('hopper'), 1.4);
    hopper.position.y += 1.6;
    hopper.position.z += 0.35;
    this.body.add(machine, hopper);
    // Grinding cogs on both sides, turning while it works.
    for (const side of [-1, 1]) {
      const cog = new THREE.Group().add(fitToFootprint(models.get('cog'), 0.9));
      cog.rotation.z = Math.PI / 2;
      cog.position.set(side * 1.08, 0.75, 0.1);
      this.cogs.push(cog);
      this.body.add(cog);
    }
    this.body.position.copy(centre(def.rect));
    const top = centre(def.rect, 3.3);
    this.lamp.position.copy(top);
    this.ring.root.position.copy(top).add(new THREE.Vector3(0, 0.55, 0));
    // Against the machine's side, so the worker collecting from the spot doesn't stand in it.
    // Flush against the outside of the machine's footprint, never into it (overlapping faces flicker).
    this.tray.root.position.copy(centre(def.zones.output)).setX(def.zones.output.x + 0.03 + 0.3);
    this.note = labels.add('note');
    this.note.at.copy(centre(def.zones.output, 1.4));
    this.inputPad = new PadProp(def.zones.input.w, def.zones.input.h, '▲', 0x6b6f8a).placeOn(def.zones.input).root;
    scene.add(this.body, this.lamp, this.ring.root, this.tray.root, this.inputPad);
    if (def.build && def.zones.build) {
      // Until it's bought, only its build pad shows: no plot markings or input pad for a machine that isn't there.
      const pad = new PadProp(def.zones.build.w, def.zones.build.h, '⚒', 0x3a7bd5).placeOn(def.zones.build).root;
      const label = labels.add('pad-title');
      label.at.copy(centre(def.zones.build, 0.7));
      scene.add(pad);
      this.plot = { pad, label };
    }
  }

  update(sim: Simulation, dt: number, timeMs: number, camera: THREE.Camera): void {
    const m = sim.state.processors[this.def.id]!;
    if (this.plot) {
      // Unbought: the plot and its build pad. Bought: the machine pops in.
      if (this.wasBuilt === false && m.built) this.popAge = 0;
      this.wasBuilt = m.built;
      this.popAge += dt;
      this.plot.pad.visible = !m.built;
      const locked = businessLevel(sim.state.earned) < this.def.build!.requiresLevel;
      if (m.built) setText(this.plot.label, '');
      else {
        const price = locked ? t('locked.level', { level: this.def.build!.requiresLevel }) : money(this.def.build!.cost - (sim.state.buildPaid[this.def.id] ?? 0));
        padTitle(this.plot.label, t('shredder.build'), price, locked);
      }
    }
    for (const o of [this.body, this.lamp, this.ring.root, this.tray.root, this.inputPad]) o.visible = m.built;
    if (!m.built) return;
    const k = Math.min(1, this.popAge / 0.5);
    this.body.scale.setScalar(k < 1 ? Math.max(0.01, Math.sin(k * Math.PI * 0.75) / Math.sin(Math.PI * 0.75)) : 1);
    const cycle = processorCycleTicks(this.def, sim.state, m);
    const status = processorStatus(this.def, m, cycle);
    const working = status === 'processing';
    this.body.position.x = this.def.rect.x + this.def.rect.w / 2 + (working ? Math.sin(timeMs / 28) * 0.03 : 0);
    this.body.rotation.z = working ? Math.sin(timeMs / 41) * 0.01 : 0;
    if (working) this.cogs.forEach((c, i) => (c.rotation.x += dt * (i === 0 ? 6 : -6)));
    (this.lamp.material as THREE.MeshBasicMaterial).color.setHex(LAMP_COLORS[status]);
    this.ring.set(working ? (m.progress + sim.alpha) / cycle : undefined);
    this.ring.face(camera);
    this.tray.show(m.tray);
    setText(this.note, status === 'blocked' ? t('station.outputFull') : '');
  }

  /** The hopper's mouth, where scrap goes in. */
  get inputPoint(): THREE.Vector3 {
    return centre(this.def.rect, 2.7).add(new THREE.Vector3(0, 0, 0.35));
  }

  /** The output pallet. */
  get outputPoint(): THREE.Vector3 {
    return this.tray.root.position.clone().setY(0.4);
  }
}

export class BinView implements View {
  private readonly prop: BinProp;
  private readonly label: Label;
  private flashUntil = 0;

  constructor(scene: THREE.Object3D, labels: LabelMaker, private readonly def: BinDef) {
    this.prop = new BinProp(def.item);
    this.prop.root.position.copy(centre(def.rect));
    // Hazard stripes on the deposit spots either side of the bin: stand here to store metal.
    const { deposit } = def.zones;
    for (const x of [deposit.x, deposit.x + deposit.w - 1]) {
      const strip = hazardStripes(1, deposit.h);
      strip.position.x = x + 0.5 - (def.rect.x + def.rect.w / 2);
      strip.position.z = deposit.y + deposit.h / 2 - (def.rect.y + def.rect.h / 2);
      this.prop.root.add(strip);
    }
    scene.add(this.prop.root);
    this.label = labels.add('bin-count');
    this.label.at.copy(centre(def.rect, 1.3));
  }

  get point(): THREE.Vector3 {
    return centre(this.def.rect, 0.8);
  }

  /** Highlights the bin after the player tried to put something into it while full. */
  flash(): void {
    this.flashUntil = performance.now() + FLASH_MS;
  }

  update(sim: Simulation): void {
    const count = sim.state.bins[this.def.id]!.count;
    const capacity = binCapacity(this.def, sim.state);
    this.prop.fill(count);
    const name = itemName(this.def.item);
    // Bins for metals the shredder can't find yet stand dim and grey, so the next unlock is in view.
    const unlocked = metalUnlocked(this.def.item, sim.state);
    this.prop.setLocked(!unlocked);
    if (!unlocked) {
      setText(this.label, t('bin.locked', { item: name }));
      this.label.el.classList.remove('warn');
      return;
    }
    const full = count >= capacity;
    setText(this.label, full ? t('station.storageFull', { item: name }) : `${name} ${count}/${capacity}`);
    this.label.el.classList.toggle('warn', full || performance.now() < this.flashUntil);
  }
}

// ---------------------------------------------------------------------------------------------- pads

class CashPadView implements View {
  private readonly title: Label;
  private readonly pad: THREE.Object3D;
  /** The level last shown, and when it went up: the pad bounces as a level is bought. */
  private shownLevel = -1;
  private boughtAt = -Infinity;

  constructor(scene: THREE.Object3D, labels: LabelMaker, private readonly def: CashPadDef) {
    this.pad = new PadProp(1, 1, '$').placeOn(def.rect).root;
    scene.add(this.pad);
    this.title = labels.add('pad-title');
    this.title.at.copy(centre(def.rect, 0.7));
  }

  update(sim: Simulation): void {
    const id: UpgradeId = this.def.upgrade;
    const def = UPGRADES[id];
    // An upgrade for a line that isn't built yet (Line speed) stays hidden until it is.
    const waiting = def.requiresLine !== undefined && !sim.state.lines[def.requiresLine]?.built;
    this.pad.visible = !waiting;
    if (waiting) {
      setText(this.title, '');
      return;
    }
    const level = sim.state.upgrades[id];
    const now = performance.now();
    if (this.shownLevel >= 0 && level > this.shownLevel) this.boughtAt = now;
    this.shownLevel = level;
    // A quick squash and spring back, over a third of a second.
    const k = (now - this.boughtAt) / 350;
    this.pad.scale.setScalar(k >= 0 && k < 1 ? 1 + Math.sin(k * Math.PI) * 0.22 * (1 - k) : 1);
    const max = level >= def.maxLevel;
    const name = upgradeTitle(id, sim, Math.min(level + 1, def.maxLevel));
    const lock = lockReason(id, sim);
    const owed = upgradeCost(id, level) - sim.state.upgradePaid[id];
    padTitle(this.title, name, max ? t('upgrade.max') : (lock ?? money(owed)), lock !== undefined);
  }
}

/** A pad's title: what its next level does, and that level's number. */
function upgradeTitle(id: UpgradeId, sim: Simulation, level: number): string {
  if (id === 'supply' && nextSupplyIsSooner(sim.state)) return t('upgrade.supplySooner', { level });
  if (id === 'extraction') {
    const metal = nextExtractionMetal(sim.state);
    if (metal) return withItemInText('upgrade.extractionFind', 'metal', metal, { level });
  }
  return t(`upgrade.${id}` as StringKey, { level });
}

/** Why an upgrade pad won't take money yet, as display text; undefined when it's available. */
function lockReason(id: UpgradeId, sim: Simulation): string | undefined {
  const def = UPGRADES[id];
  const gate = requiredLevel(id, sim.state.upgrades[id]);
  if (gate && businessLevel(sim.state.earned) < gate) return t('locked.level', { level: gate });
  if (def.requiresLine && !sim.state.lines[def.requiresLine]?.built) return t('locked.line', { name: lineName(sim, def.requiresLine) });
  return undefined;
}

/** "Line 2" for a factory line id. */
export function lineName(sim: Simulation, lineId: string): string {
  for (const s of sim.stations) {
    if (s.kind !== 'factory') continue;
    const i = s.lines.findIndex((l) => l.id === lineId);
    if (i >= 0) return t('line.name', { n: i + 1 });
  }
  return lineId;
}

class StaffHutView implements View {
  private readonly title: Label;

  constructor(scene: THREE.Object3D, models: Models, labels: LabelMaker, private readonly def: StaffHutDef) {
    const hut = new THREE.Group().add(fitToFootprint(models.get('hut'), 2.2));
    hut.position.copy(centre(def.rect));
    scene.add(hut, new PadProp(def.zones.hire.w, def.zones.hire.h, '+', 0x3a7bd5).placeOn(def.zones.hire).root);
    this.title = labels.add('pad-title');
    this.title.at.copy(centre(def.zones.hire, 0.7));
  }

  update(sim: Simulation): void {
    const hired = sim.state.employees.length;
    const cost = STAFF.costs[hired];
    const name = t('staff.title', { hired, max: STAFF.costs.length });
    const gate = hireLevel(hired);
    const locked = cost !== undefined && businessLevel(sim.state.earned) < gate;
    const price = locked
      ? t('locked.level', { level: gate })
      : cost === undefined
        ? t('staff.full')
        : cost === 0
          ? t('staff.free')
          : money(cost - sim.state.hirePaid);
    padTitle(this.title, name, price, locked);
  }
}

// ---------------------------------------------------------------------------------------------- people

/** The glyph for each area on an employee's badge, drawn white on the area's colour (24×24). */
const AREA_ICONS: Readonly<Record<StaffArea, string>> = {
  // A nut, for the scrap.
  scrap: '<path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z" fill="#fff"/><circle cx="12" cy="12" r="3.4" fill="currentColor"/>',
  // A bin with its lid, for storage.
  storage: '<path d="M3.5 4.5h17v4h-17zM5 10h14v10.5H5z" fill="#fff"/><path d="M9.5 13.5h5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  // A sawtooth-roofed factory with its chimney.
  factory: '<path d="M2.5 21V10.5l5.5 3.2v-3.2l5.5 3.2v-3.2l5 2.9V3h3.5v18z" fill="#fff"/>',
};

/** Height of the badge's bottom over an employee's feet, clear of their head (they're scaled up 1.7×). */
const BADGE_Y = 1.75;

/** The badge's markup: one round icon per area, with the names for screen readers. */
function badgeHtml(areas: Iterable<StaffArea>): string {
  const list = [...areas];
  const icons = list.map((a) => `<i class="${a}"><svg viewBox="0 0 24 24" aria-hidden="true">${AREA_ICONS[a]}</svg></i>`).join('');
  return `${icons}<span class="sr">${list.map((a) => t(`staff.area.${a}`)).join(', ')}</span>`;
}

/**
 * Employees, each a character easing along their simulated route with their load on their back, under a
 * badge with the area they look after (scrap, storage, the factory), so an employee standing still can be
 * read at a glance: nothing to do in their area. Someone covering the whole yard has no badge.
 */
export class StaffView implements View {
  readonly characters: Character[] = [];
  private readonly badges: Label[] = [];
  /** What each badge shows now ('' for none), so its markup is only rebuilt when that changes. */
  private readonly badgeKeys: string[] = [];
  private readonly top = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly models: Models,
    private readonly labels: LabelMaker,
  ) {}

  /** The character for an employee id. */
  byId(sim: Simulation, id: number): Character | undefined {
    const i = sim.state.employees.findIndex((e) => e.id === id);
    return i < 0 ? undefined : this.characters[i];
  }

  update(sim: Simulation, dt: number): void {
    const list = sim.state.employees;
    while (this.characters.length < list.length) {
      const c = new Character(this.models, 'worker');
      const e = list[this.characters.length]!;
      c.root.position.set(e.x, 0, e.y);
      this.characters.push(c);
      this.scene.add(c.root);
      this.badges.push(this.labels.add('staff-area'));
      this.badgeKeys.push('');
    }
    const alpha = sim.alpha;
    list.forEach((e, i) => {
      // Employees move on the simulation tick; blend between the last two ticks, as for the player.
      const prev = sim.prevStaff.get(e.id) ?? e;
      const c = this.characters[i]!;
      c.update(dt, prev.x + (e.x - prev.x) * alpha, prev.y + (e.y - prev.y) * alpha, e.stack);
      const areas = workAreas(sim.state, e);
      const key = areas.size === 3 ? '' : [...areas].join(' ');
      const badge = this.badges[i]!;
      if (key !== this.badgeKeys[i]) {
        badge.el.innerHTML = key ? badgeHtml(areas) : '';
        this.badgeKeys[i] = key;
      }
      // Over the head, or over the stack when it's piled higher.
      c.stackTop(this.top);
      badge.at.set(c.root.position.x, Math.max(BADGE_Y, this.top.y + 0.3), c.root.position.z);
      badge.visible = key !== '';
    });
    for (let i = list.length; i < this.badges.length; i++) this.badges[i]!.visible = false;
  }
}

/**
 * The next step that earns money, for "Earn $X more" goals: load a waiting truck (from your hands, or the
 * line that makes what it wants), sell what you carry, shred the scrap you carry, take metal off the
 * shredder, or else go and collect scrap.
 */
export function earnHint(sim: Simulation): { station: string; zone: string } {
  const { state, stations } = sim;
  const stack = state.player.stack;
  for (const s of stations) {
    if (s.kind !== 'bay') continue;
    const bay = state.bays[s.id];
    if (bay?.phase !== 'waiting' || !bay.item || bay.have >= bay.want) continue;
    if (stack.includes(bay.item)) return { station: s.id, zone: 'load' };
    const factory = stations.find((f) => f.kind === 'factory');
    const line = factory?.kind === 'factory' ? factory.lines.find((l) => state.lines[l.id]?.outItem === bay.item && state.lines[l.id]!.out > 0) : undefined;
    if (factory && line) return { station: factory.id, zone: line.id };
  }
  // Products the big contract or the statue still wants go there before the stall.
  const dock = stations.find((s) => s.kind === 'dock');
  if (dock && stack.some((i) => contractNeeds(state, i) > 0)) return { station: dock.id, zone: 'load' };
  const plot = stations.find((s) => s.kind === 'monument');
  if (plot && stack.some((i) => monumentNeeds(state, i) > 0)) return { station: plot.id, zone: 'deliver' };
  if (stack.some(isProduct) && stations.some((s) => s.kind === 'outlet')) {
    const outlet = stations.find((s) => s.kind === 'outlet')!;
    return { station: outlet.id, zone: 'sell' };
  }
  if (stack.some(isMetal)) {
    const dealer = stations.find((s) => s.kind === 'dealer');
    if (dealer) return { station: dealer.id, zone: 'sell' };
  }
  if (stack.some(isShredderInput)) return { station: 'shredder', zone: 'input' };
  const shredder = state.processors.shredder;
  if (shredder && ITEM_IDS.some((i) => isMetal(i) && shredder.tray[i] > 0)) return { station: 'shredder', zone: 'output' };
  return { station: 'dump', zone: 'field' };
}

/** How high over a pad the hint arrow's tip floats: above the name tag drawn just over the pad. */
const ARROW_OVER_PAD = 2;
/** Gap kept between the edge pointer and the screen edges; more at the top, under the HUD. */
const EDGE_MARGIN = { side: 56, top: 130, bottom: 58 };
/** The target counts as on screen (no edge arrow) inside this inset, even if it's under the top bar. */
const ON_SCREEN_INSET = 24;

/**
 * Points the player at what the current objective is about, when hints are on: a bobbing arrow over
 * it in the world and, while it's off screen, an arrow on the screen edge pointing the way. For
 * "pick up scrap" it points at the nearest piece rather than the middle of the dump site.
 */
export class HintArrow {
  readonly root = new THREE.Group();
  private readonly edge: HTMLDivElement;
  private readonly target = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  /** The HUD's bottom edge (CSS px), measured now and then: an arrow tip behind the HUD counts as off screen. */
  private hudBottom = 0;
  private measureIn = 0;

  constructor(
    private readonly stations: readonly StationDef[],
    /** Whether objective hints are on (the Hints setting). */
    private readonly hints: () => boolean,
    /** Whether the arrow may show at all (not while the menu is up). */
    private readonly active: () => boolean,
    private readonly uiLayer: HTMLElement,
    /** The canvas size in CSS pixels. */
    private readonly size: () => { width: number; height: number },
  ) {
    // A fat down-pointing arrow in bright green with a dark outline, drawn over the world so no machine
    // can hide it, but under every other overlay (render orders below the ring gauges' 10).
    const shape = new THREE.Shape()
      .moveTo(-0.22, 0.75)
      .lineTo(0.22, 0.75)
      .lineTo(0.22, 0.25)
      .lineTo(0.5, 0.25)
      .lineTo(0, -0.35)
      .lineTo(-0.5, 0.25)
      .lineTo(-0.22, 0.25)
      .closePath();
    const geo = new THREE.ShapeGeometry(shape);
    const layer = (color: number, scale: number, order: number, y = 0) => {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true }));
      mesh.scale.setScalar(scale);
      mesh.position.y = y;
      mesh.renderOrder = order;
      return mesh;
    };
    // Same look as the off-screen arrow: dark outline, a solid drop shadow under it and a light stripe
    // down the shaft, so it reads as a chunky 3D badge rather than a flat cut-out.
    const shadow = layer(0x1d2238, 1.16, 1, -0.12);
    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(0.09, 0.42).translate(-0.09, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xa6f5bd, depthTest: false, depthWrite: false, transparent: true }),
    );
    stripe.renderOrder = 4;
    this.root.add(shadow, layer(0x1d2238, 1.16, 2, -0.02), layer(0x3fd46b, 1, 3), stripe);
    this.edge = document.createElement('div');
    this.edge.className = 'hint-edge';
    // A fat arrow pointing right; it's turned to point the way (see placeEdge).
    this.edge.innerHTML =
      '<svg class="hint-edge-arrow" viewBox="0 0 64 64" aria-hidden="true"><path d="M6 23h26V9l26 23-26 23V41H6z" fill="#3fd46b" stroke="#1d2238" stroke-width="3.5" stroke-linejoin="round"/><path d="M12 28h24" stroke="#a6f5bd" stroke-width="4" stroke-linecap="round"/></svg>';
    this.edge.hidden = true;
    // The lowest overlay: under the world labels and everything else in the UI.
    uiLayer.prepend(this.edge);
  }

  update(sim: Simulation, _dt: number, timeMs: number, camera: THREE.Camera): void {
    const point = this.active() ? this.point(sim) : null;
    this.root.visible = point !== null;
    if (!point) {
      this.edge.hidden = true;
      return;
    }
    // Faces the camera and bounces, pointing down at the target.
    this.root.position.copy(point).setY(point.y + 0.35 + Math.abs(Math.sin(timeMs / 230)) * 0.4);
    this.root.quaternion.copy(camera.quaternion);
    this.placeEdge(point, camera);
    // One arrow at a time: the edge one stands in while the world one is off screen or behind the HUD.
    this.root.visible = this.edge.hidden === true;
  }

  /**
   * Where the arrow goes: the Scrap Dealer while the player carries metal whose storage is full, else the
   * objective's zone, or for the dump site the nearest piece of scrap.
   */
  private point(sim: Simulation): THREE.Vector3 | null {
    if (unstorableMetal(sim.state, sim.stations)) {
      const dealer = this.stations.find((s) => s.kind === 'dealer');
      if (dealer?.kind === 'dealer') return this.target.copy(centre(dealer.zones.sell, 1.3));
    }
    // Pointing the way to the dealer is a warning and shows even with Hints off; the objective's is a hint.
    if (!this.hints()) return null;
    const objective = currentObjective(sim.state);
    // A level goal has no one place to go: point at the next step that earns.
    const hint = objective && !objective.hint && objective.id.startsWith('reachLevel') ? earnHint(sim) : objective?.hint;
    const station = hint && this.stations.find((s) => s.id === hint.station);
    if (!hint || !station) return null;
    if (station.kind === 'dump') {
      const { player, field } = sim.state;
      let best: { x: number; y: number } | undefined;
      let bestD = Infinity;
      for (const p of field.pieces) {
        if (p.locked) continue;
        const d = (p.x - player.x) ** 2 + (p.y - player.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      if (best) return this.target.set(best.x, 1.1, best.y);
    }
    const rect =
      station.kind === 'factory' && hint.zone.startsWith('line-')
        ? station.lines.find((l) => l.id === hint.zone)?.output
        : (station.zones as Readonly<Record<string, Rect>>)[hint.zone];
    // High enough to point at the pad's name tag (just above the pad) rather than cover it.
    return rect ? this.target.copy(centre(rect, ARROW_OVER_PAD)) : null;
  }

  /** Shows the edge arrow, pointing the way, while the target is off screen; hides it otherwise. */
  private placeEdge(point: THREE.Vector3, camera: THREE.Camera): void {
    const { width, height } = this.size();
    this.v.copy(point).project(camera);
    const behind = this.v.z > 1;
    let x = (this.v.x * 0.5 + 0.5) * width;
    let y = (-this.v.y * 0.5 + 0.5) * height;
    const left = EDGE_MARGIN.side;
    const right = width - EDGE_MARGIN.side;
    const top = EDGE_MARGIN.top;
    const bottom = height - EDGE_MARGIN.bottom;
    const inset = ON_SCREEN_INSET;
    // The objective bar and cash chip cover the top of the screen (most of it on short screens): an arrow
    // behind them can't be seen, so point at it from the edge instead.
    if (--this.measureIn <= 0) {
      this.measureIn = 30;
      const hud = this.uiLayer.querySelector<HTMLElement>('.hud');
      this.hudBottom = hud && hud.offsetParent !== null ? hud.getBoundingClientRect().bottom - this.uiLayer.getBoundingClientRect().top : 0;
    }
    if (!behind && x >= inset && x <= width - inset && y >= Math.max(inset, this.hudBottom) && y <= height - inset) {
      this.edge.hidden = true;
      return;
    }
    // From the middle of the screen towards the target, stopped at the margin box.
    const cx = width / 2;
    const cy = (top + bottom) / 2;
    let dx = x - cx;
    let dy = y - cy;
    if (behind) {
      dx = -dx;
      dy = -dy;
    }
    const scale = Math.min(Math.abs((dx > 0 ? right - cx : left - cx) / (dx || 1e-6)), Math.abs((dy > 0 ? bottom - cy : top - cy) / (dy || 1e-6)));
    x = cx + dx * scale;
    y = cy + dy * scale;
    this.edge.hidden = false;
    this.edge.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    this.edge.style.setProperty('--angle', `${Math.atan2(dy, dx).toFixed(3)}rad`);
  }
}
