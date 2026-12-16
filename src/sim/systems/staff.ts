// Employees: hired helpers who look for the most useful job they can see and do it. They carry items like
// the player but never spend money. Order of preference, when empty-handed:
//   1. take products a waiting truck wants from a factory line's output spot,
//   2. clear a line that's stuck (output full, or old products no truck wants) to sell at the stall,
//   3. clear a shredder's output tray: into the bins, or to the Scrap Dealer when the bins are full and the
//      tray is filling up (so a full bin never stops the shredder),
//   4. collect scrap from the dump site for a shredder with room.
// With more than one employee, each keeps to an area (staffAreas) so they spread over the yard instead of
// all rushing to the same job. Emergencies anywhere (a stopped shredder, a truck about to leave) go to the
// nearest free employee, and with nothing to do in their own area they help where the yard is behind, or
// else walk back to a spot in their area to wait.
// Holding something, they deliver it: products to a truck that wants them or else the stall, metal to its
// bin or else the Scrap Dealer, scrap to a shredder (collecting more first if their hands aren't full).
import { CARRY, ORDERS, STAFF } from '../../data/balance';
import { STAFF_HOMES } from '../../data/layout';
import { isMetal, isProduct, isShredderInput, ITEM_IDS, WRECK, type ItemId } from '../../data/items';
import { LINE_OUTPUT } from '../../data/balance';
import { PIECE_KINDS, pieceItem } from '../../data/scrap';
import { SIM } from '../../config';
import { binCapacity, hopperCapacity, priceOf, processorCycleTicks, staffCapacity, staffScrapCapacity, staffSpeed, trayCapacity } from '../effective';
import type { SimEvent } from '../events';
import type { Grid } from '../grid';
import { findPath, nearestWalkableIn } from '../path';
import { secondsToTicks, type Employee, type GameState } from '../state';
import type { BayDef, BinDef, DealerDef, DockDef, DumpDef, FactoryDef, LineDef, MonumentDef, OutletDef, ProcessorDef, Rect } from '../stations';
import type { Vec2 } from '../vec';
import { loadOrder } from './bays';
import { contractNeeds, loadContract } from './contracts';
import { endgameLine } from './manufacturing';
import { deliverMonument, monumentNeeds, stageOpen } from './monument';
import { trayTotal } from './processing';

export type StaffTarget =
  | { kind: 'piece'; pieceId: number }
  | { kind: 'tray'; shredderId: string; overflow: boolean }
  /** Products off a line: for a truck (bayId), for the contract, or to clear a stuck line (neither). */
  | { kind: 'line'; lineId: string; bayId: string | null; contract?: true; statue?: true }
  | { kind: 'bay'; bayId: string }
  | { kind: 'bin'; binId: string }
  | { kind: 'hopper'; shredderId: string }
  | { kind: 'dealer' }
  | { kind: 'stall' }
  | { kind: 'dock' }
  | { kind: 'monument' };

/** Per-employee plans; not saved (rebuilt after a load). */
export interface Brain {
  target: StaffTarget | null;
  path: Vec2[];
  budget: number;
  /** Ticks to wait before looking for work again after finding none. */
  rest: number;
  /** Products in hand fetched for the contract or the statue: they go there before any truck. */
  bound?: 'contract' | 'statue';
}

export interface StaffWorld {
  grid: Grid;
  dump: DumpDef;
  shredders: readonly ProcessorDef[];
  bins: readonly BinDef[];
  factories: readonly FactoryDef[];
  bays: readonly BayDef[];
  dealer?: DealerDef;
  outlet?: OutletDef;
  dock?: DockDef;
  monument?: MonumentDef;
}

const REACH = 0.35;

export function staffPlace(e: Employee): string {
  return `staff-${e.id}`;
}

function lines(world: StaffWorld): LineDef[] {
  return world.factories.flatMap((f) => [...f.lines]);
}

/** Whether a line's products are kept for the big jobs: it's the endgame line and they want what's on it. */
function bigJobsOutput(world: StaffWorld, state: GameState, line: LineDef): boolean {
  const item = state.lines[line.id]!.outItem;
  if (!item) return false;
  const reserved = world.factories.some((f) => endgameLine(f, state) === line);
  return reserved && (contractNeeds(state, item) > 0 || monumentNeeds(state, item) > 0);
}

function builtShredders(world: StaffWorld, state: GameState): ProcessorDef[] {
  return world.shredders.filter((s) => state.processors[s.id]!.built);
}

/** Room left in a bin, counting what's already in it. */
function binRoom(state: GameState, bin: BinDef): number {
  return binCapacity(bin, state) - state.bins[bin.id]!.count;
}

function binFor(world: StaffWorld, item: ItemId): BinDef | undefined {
  return world.bins.find((b) => b.item === item);
}

/** A truck waiting for `item` that still needs some, if any. */
function truckWanting(world: StaffWorld, state: GameState, item: ItemId): BayDef | undefined {
  return world.bays.find((b) => {
    const s = state.bays[b.id]!;
    return s.phase === 'waiting' && s.item === item && s.have < s.want;
  });
}

/** A line whose products are stuck on its spot: output full, or from an old recipe, with no truck wanting them. */
function stuckLine(world: StaffWorld, state: GameState, line: LineDef): boolean {
  const st = state.lines[line.id]!;
  if (st.out === 0 || !st.outItem || truckWanting(world, state, st.outItem) || contractNeeds(state, st.outItem) > 0) return false;
  return st.out >= LINE_OUTPUT || st.outItem !== st.product;
}

/** The parts of the yard an employee looks after. */
export type StaffArea = 'scrap' | 'storage' | 'factory';

/**
 * Who covers what, by hire order: one employee does everything; two split the shredders (scrap in, metal
 * out) from the factory. From three on, at least two always run the factory lines (user request): three
 * are one on scrap and storage and two on the factory; four take scrap, storage and two on the factory,
 * and later hires double up on scrap, then storage.
 */
const TEAMS: readonly (readonly (readonly StaffArea[])[])[] = [
  [],
  [['scrap', 'storage', 'factory']],
  [['scrap', 'storage'], ['factory']],
  [['scrap', 'storage'], ['factory'], ['factory']],
];
const ROTATION: readonly StaffArea[] = ['scrap', 'storage', 'factory', 'factory', 'scrap', 'storage'];

export function staffAreas(state: GameState, e: Employee): readonly StaffArea[] {
  const n = state.employees.length;
  const i = Math.max(0, state.employees.indexOf(e));
  const team = TEAMS[n];
  if (team) return team[i] ?? ['scrap', 'storage', 'factory'];
  return [ROTATION[i % ROTATION.length]!];
}

/**
 * The areas an employee actually works: their share (staffAreas), except that a factory hand helps the
 * shredders until a factory line is built, as there is nothing to run there yet.
 */
export function workAreas(state: GameState, e: Employee): ReadonlySet<StaffArea> {
  const areas = new Set(staffAreas(state, e));
  if (areas.has('factory') && areas.size === 1 && !Object.values(state.lines).some((l) => l.built)) {
    areas.add('scrap').add('storage');
  }
  return areas;
}

/** The area whose spot an employee waits at, if any: one who covers everything waits where they are. */
function homeArea(state: GameState, e: Employee): StaffArea | undefined {
  if (workAreas(state, e).size === 3) return undefined;
  // Scrap and storage together: by the shredders, between the two jobs.
  return staffAreas(state, e).at(-1);
}

/** Where an employee with nothing to do waits: their area's spot, beside anyone else already waiting there. */
export function staffHome(state: GameState, e: Employee, grid: Grid): Vec2 | undefined {
  const area = homeArea(state, e);
  if (!area) return undefined;
  const before = state.employees.slice(0, Math.max(0, state.employees.indexOf(e)));
  const k = before.filter((other) => homeArea(state, other) === area).length;
  const spots = STAFF_HOMES[area];
  const spot = spots[k % spots.length]!;
  // The nearest walkable tile, should the layout put something on the spot.
  return nearestWalkableIn(grid, { x: Math.floor(spot.x) - 1, y: Math.floor(spot.y) - 1, w: 3, h: 3 }, spot);
}

function claims(brains: ReadonlyMap<number, Brain>, self: number) {
  const pieces = new Set<number>();
  const lineBay = new Set<string>();
  const lineClear = new Set<string>();
  const trays = new Set<string>();
  for (const [id, b] of brains) {
    if (id === self || !b.target) continue;
    const t = b.target;
    if (t.kind === 'piece') pieces.add(t.pieceId);
    if (t.kind === 'tray') trays.add(t.shredderId);
    if (t.kind === 'line') (t.bayId ? lineBay.add(t.bayId) : lineClear.add(t.lineId));
  }
  return { pieces, lineBay, lineClear, trays };
}

/** Under this share of its patience left, a waiting truck is about to leave: an emergency. */
const LEAVING_SOON = 1 / 3;
/** How far behind (0 to 1) a job elsewhere must be before an idle employee leaves their area to help. */
const HELP_LAG = 0.5;

/** Whether an employee is free to answer an emergency: idle or collecting scrap, holding nothing but scrap. */
function available(e: Employee, brains: ReadonlyMap<number, Brain>): boolean {
  const t = brains.get(e.id)?.target;
  return (!t || t.kind === 'piece') && e.stack.every(isShredderInput);
}

/**
 * The best job for this employee right now, or null. In order:
 *   1. an emergency anywhere in the yard (a stopped shredder, a truck about to leave with its products
 *      waiting at a line), if no free colleague is nearer to it;
 *   2. their own areas' work: truck loads, stuck lines, shredder trays, then collecting scrap;
 *   3. with nothing to do there, help wherever the yard is at least HELP_LAG behind.
 */
function chooseTarget(
  e: Employee,
  state: GameState,
  world: StaffWorld,
  brains: ReadonlyMap<number, Brain>,
  emergencyOnly = false,
): StaffTarget | null {
  const taken = claims(brains, e.id);
  const areas = workAreas(state, e);
  const scrapOnly = e.stack.every(isShredderInput);
  const room = (scrapOnly ? staffScrapCapacity(state) : staffCapacity(state)) - e.stack.length;
  const shredders = builtShredders(world, state);
  const hopperRoom = (s: ProcessorDef) => hopperCapacity(s, state) - state.processors[s.id]!.hopper;
  const roomiest = () => shredders.reduce<ProcessorDef | undefined>((best, s) => (hopperRoom(s) > (best ? hopperRoom(best) : 0) ? s : best), undefined);
  const patience = secondsToTicks(ORDERS.patienceS);

  const nearestPiece = () => {
    let best: { id: number; d: number } | undefined;
    for (const p of state.field.pieces) {
      if (taken.pieces.has(p.id) || p.locked) continue;
      if (!isShredderInput(pieceItem(p.kind)) || PIECE_KINDS[p.kind]!.units > room) continue;
      // A golden wreck comes before any scrap, wherever it lies.
      const d = Math.hypot(p.x - e.x, p.y - e.y) - (pieceItem(p.kind) === WRECK ? 1000 : 0);
      if (!best || d < best.d) best = { id: p.id, d };
    }
    return best;
  };

  const trayJob = (): StaffTarget | null => {
    for (const s of shredders) {
      if (taken.trays.has(s.id)) continue;
      const machine = state.processors[s.id]!;
      const tray = machine.tray;
      // The shredder has stopped (a finished piece is waiting for tray room) or soon will: take everything,
      // storing what fits and selling the rest, rather than only the metal that has room.
      const nearlyFull = trayTotal(machine) >= trayCapacity(s, state) - 2;
      if ((stopped(s, state) || nearlyFull) && world.dealer) return { kind: 'tray', shredderId: s.id, overflow: true };
      const storable = ITEM_IDS.some((item) => tray[item] > 0 && binFor(world, item) && binRoom(state, binFor(world, item)!) > 0);
      if (storable) return { kind: 'tray', shredderId: s.id, overflow: false };
    }
    return null;
  };

  /** Trucks waiting for products a line has ready, with how far behind each is (the patience used up). */
  const truckJobs = (): { job: StaffTarget; lag: number }[] => {
    const jobs: { job: StaffTarget; lag: number }[] = [];
    for (const b of world.bays) {
      const bay = state.bays[b.id]!;
      if (bay.phase !== 'waiting' || !bay.item || bay.have >= bay.want || taken.lineBay.has(b.id)) continue;
      const lag = 1 - bay.timer / patience;
      // The big jobs' line serves a truck only when it's about to leave.
      const line = lines(world).find(
        (l) =>
          state.lines[l.id]!.outItem === bay.item &&
          state.lines[l.id]!.out > 0 &&
          (lag >= 1 - LEAVING_SOON || !bigJobsOutput(world, state, l)),
      );
      if (line) jobs.push({ job: { kind: 'line', lineId: line.id, bayId: b.id }, lag });
    }
    return jobs;
  };
  const stuckJob = (): StaffTarget | null => {
    if (!world.outlet) return null;
    const stuck = lines(world).find((l) => !taken.lineClear.has(l.id) && stuckLine(world, state, l));
    return stuck ? { kind: 'line', lineId: stuck.id, bayId: null } : null;
  };

  /** A line with products the contract still wants, if nobody's already fetching them. */
  const contractJob = (): StaffTarget | null => {
    if (!world.dock) return null;
    const line = lines(world).find((l) => {
      const st = state.lines[l.id]!;
      return !taken.lineClear.has(l.id) && st.out > 0 && !!st.outItem && contractNeeds(state, st.outItem) > 0;
    });
    return line ? { kind: 'line', lineId: line.id, bayId: null, contract: true } : null;
  };

  /** A line with products the statue's open stage still wants: the big jobs' line, or one no truck is waiting on. */
  const statueJob = (): StaffTarget | null => {
    if (!world.monument || !stageOpen(state)) return null;
    const line = lines(world).find((l) => {
      const st = state.lines[l.id]!;
      if (taken.lineClear.has(l.id) || st.out === 0 || !st.outItem || monumentNeeds(state, st.outItem) === 0) return false;
      return bigJobsOutput(world, state, l) || !truckWanting(world, state, st.outItem);
    });
    return line ? { kind: 'line', lineId: line.id, bayId: null, statue: true } : null;
  };

  // Factory work in order: a waiting truck's load, the contract's products, the statue's, then a line stuck
  // with products nobody wants (to the stall).
  const factoryJob = (): StaffTarget | null => {
    if (!areas.has('factory')) return null;
    return truckJobs()[0]?.job ?? contractJob() ?? statueJob() ?? stuckJob();
  };

  // Emergencies, wherever they are: left to a free colleague who is nearer, so only one answers.
  const emergency = (): StaffTarget | null => {
    const found: StaffTarget[] = [];
    if (world.dealer) for (const s of shredders) if (stopped(s, state) && !taken.trays.has(s.id)) found.push({ kind: 'tray', shredderId: s.id, overflow: true });
    for (const t of truckJobs()) if (t.lag >= 1 - LEAVING_SOON) found.push(t.job);
    for (const job of found) {
      const at = destination(e, job, state, world);
      if (!at) continue;
      const d = Math.hypot(at.x - e.x, at.y - e.y);
      const nearer = state.employees.some((o) => o !== e && available(o, brains) && Math.hypot(at.x - o.x, at.y - o.y) < d);
      if (!nearer) return job;
    }
    return null;
  };

  // Nothing to do in their own areas: help wherever the yard is furthest behind: a truck running out of
  // patience, a stuck line, or a shredder running low on scrap. (Not the trays: carrying metal off to the
  // bins kept factory hands away when trucks came, and a stopped shredder is already an emergency.)
  const helpJob = (): StaffTarget | null => {
    let best: { job: StaffTarget; lag: number } | null = null;
    const consider = (t: { job: StaffTarget; lag: number } | null) => {
      if (t && t.lag >= HELP_LAG && (!best || t.lag > best.lag)) best = t;
    };
    for (const t of truckJobs()) consider(t);
    const stuck = stuckJob();
    if (stuck) consider({ job: stuck, lag: 0.5 });
    const target = roomiest();
    if (target && hopperRoom(target) > 0) {
      const piece = nearestPiece();
      if (piece) consider({ job: { kind: 'piece', pieceId: piece.id }, lag: hopperRoom(target) / hopperCapacity(target, state) });
    }
    return (best as { job: StaffTarget } | null)?.job ?? null;
  };

  if (emergencyOnly) return emergency();

  if (e.stack.length > 0) {
    for (const item of new Set(e.stack)) {
      if (isProduct(item)) {
        const bound = brains.get(e.id)?.bound;
        if (bound === 'contract' && world.dock && contractNeeds(state, item) > 0) return { kind: 'dock' };
        if (bound === 'statue' && world.monument && monumentNeeds(state, item) > 0) return { kind: 'monument' };
        const bay = truckWanting(world, state, item);
        if (bay) return { kind: 'bay', bayId: bay.id };
        if (world.dock && contractNeeds(state, item) > 0) return { kind: 'dock' };
        if (world.monument && monumentNeeds(state, item) > 0) return { kind: 'monument' };
        if (world.outlet) return { kind: 'stall' };
      } else if (isMetal(item)) {
        const bin = binFor(world, item);
        if (bin && binRoom(state, bin) > 0) return { kind: 'bin', binId: bin.id };
        if (world.dealer) return { kind: 'dealer' };
      }
    }
    if (e.stack.every(isShredderInput)) {
      const target = roomiest();
      const space = target ? hopperRoom(target) : 0;
      // Collecting scrap comes last: with other work waiting, drop what's in hand at the shredder first.
      const busy = !!emergency() || !!factoryJob() || (areas.has('storage') && !!trayJob());
      const more = !busy && room > 0 && space > e.stack.length ? nearestPiece() : undefined;
      if (more) return { kind: 'piece', pieceId: more.id };
      if (target && space > 0) return { kind: 'hopper', shredderId: target.id };
      // Every hopper is full, so a shredder's tray is backed up (its bins full too): clear it, scrap in
      // hand and all, and sell the excess metal, or nobody ever frees the shredder.
      // (The scrap doesn't count against their hands for this, so even full hands can unjam it.)
      return trayJob();
    }
    return null;
  }

  // Empty-handed: emergencies first, then their own areas (trucks, stuck lines, the shredders' trays, and
  // collecting scrap last of all), then helping out elsewhere.
  const urgent = emergency();
  if (urgent) return urgent;
  const factory = factoryJob();
  if (factory) return factory;
  const tray = areas.has('storage') ? trayJob() : null;
  if (tray) return tray;
  // Scrap hands fetch a load even while the hoppers are full, and wait by the shredder with it: walking to
  // the dump only once a hopper has room left the shredders standing empty for a while each time.
  if (areas.has('scrap') && shredders.length > 0) {
    const piece = nearestPiece();
    if (piece) return { kind: 'piece', pieceId: piece.id };
  }
  return areas.size < 3 ? helpJob() : null;
}

/** Whether a shredder has stopped: a finished piece is waiting for room in its tray. */
function stopped(s: ProcessorDef, state: GameState): boolean {
  const machine = state.processors[s.id]!;
  return machine.progress >= processorCycleTicks(s, state, machine);
}

/** Where to walk for a target. */
function destination(e: Employee, target: StaffTarget, state: GameState, world: StaffWorld): Vec2 | undefined {
  const zone = (r: Rect) => nearestWalkableIn(world.grid, r, e);
  const shredder = (id: string) => world.shredders.find((s) => s.id === id)!;
  switch (target.kind) {
    case 'piece': {
      const p = state.field.pieces.find((q) => q.id === target.pieceId);
      return p ? { x: p.x, y: p.y } : undefined;
    }
    case 'tray':
      return zone(shredder(target.shredderId).zones.output);
    case 'hopper':
      return zone(shredder(target.shredderId).zones.input);
    case 'line':
      return zone(lines(world).find((l) => l.id === target.lineId)!.output);
    case 'bay':
      return zone(world.bays.find((b) => b.id === target.bayId)!.zones.load);
    case 'bin':
      return zone(world.bins.find((b) => b.id === target.binId)!.zones.deposit);
    case 'dealer':
      return world.dealer && zone(world.dealer.zones.sell);
    case 'stall':
      return world.outlet && zone(world.outlet.zones.sell);
    case 'dock':
      return world.dock && zone(world.dock.zones.load);
    case 'monument':
      return world.monument && zone(world.monument.zones.deliver);
  }
}

/** Whether a target still makes sense (e.g. the piece wasn't taken, the truck didn't leave). */
function stillValid(target: StaffTarget, state: GameState): boolean {
  switch (target.kind) {
    case 'piece':
      return state.field.pieces.some((p) => p.id === target.pieceId);
    case 'bay':
      return state.bays[target.bayId]!.phase === 'waiting' && state.bays[target.bayId]!.have < state.bays[target.bayId]!.want;
    case 'dock':
      return state.contract.phase === 'active';
    case 'line': {
      if (target.contract) return state.contract.phase === 'active';
      if (target.statue) return stageOpen(state);
      if (!target.bayId) return true;
      const bay = state.bays[target.bayId]!;
      return bay.phase === 'waiting' && bay.have < bay.want;
    }
    default:
      return true;
  }
}

/** Sells one item matching `wanted` from the employee's hands, at its price. */
function sellOne(e: Employee, state: GameState, events: SimEvent[], station: string, wanted: (i: ItemId) => boolean): 'more' | 'done' {
  let index = e.stack.length - 1;
  while (index >= 0 && !wanted(e.stack[index]!)) index--;
  if (index < 0) return 'done';
  const item = e.stack[index]!;
  e.stack.splice(index, 1);
  const value = priceOf(item, state);
  state.money += value;
  state.earned += value;
  events.push({ type: 'sold', station, item, value, staff: true });
  return 'more';
}

/**
 * Does one item's worth of the job at the destination. Returns 'more' to keep going, 'done' when the job
 * is finished.
 */
function act(e: Employee, target: StaffTarget, state: GameState, world: StaffWorld, events: SimEvent[]): 'more' | 'done' {
  const place = staffPlace(e);
  const room = staffCapacity(state) - e.stack.length;
  switch (target.kind) {
    case 'piece': {
      const i = state.field.pieces.findIndex((p) => p.id === target.pieceId);
      if (i < 0) return 'done';
      const piece = state.field.pieces[i]!;
      const units = PIECE_KINDS[piece.kind]!.units;
      if (units > staffScrapCapacity(state) - e.stack.length || !e.stack.every(isShredderInput)) return 'done';
      state.field.pieces.splice(i, 1);
      const got = pieceItem(piece.kind);
      for (let u = 0; u < units; u++) e.stack.push(got);
      for (let u = 0; u < units; u++) events.push({ type: 'itemMoved', item: got, from: world.dump.id, to: place });
      return 'done';
    }
    case 'tray': {
      const tray = state.processors[target.shredderId]!.tray;
      // Scrap already in hand doesn't take room here: an employee stuck holding it can still clear the jam.
      if (staffCapacity(state) - e.stack.filter((i) => !isShredderInput(i)).length <= 0) return 'done';
      const fits = (i: ItemId) => {
        const bin = binFor(world, i);
        return !!bin && binRoom(state, bin) > e.stack.filter((s) => s === i).length;
      };
      // Metal that fits in storage first (the copper a line needs mustn't sit behind the iron); when clearing a
      // jam, then the rest, to sell.
      const item =
        ITEM_IDS.find((i) => tray[i] > 0 && fits(i)) ?? (target.overflow ? ITEM_IDS.find((i) => tray[i] > 0) : undefined);
      if (!item) return 'done';
      tray[item]--;
      e.stack.push(item);
      events.push({ type: 'itemMoved', item, from: target.shredderId, to: place });
      return 'more';
    }
    case 'line': {
      const st = state.lines[target.lineId]!;
      const item = st.outItem;
      if (!item || st.out === 0 || room <= 0) return 'done';
      if (target.bayId) {
        const bay = state.bays[target.bayId]!;
        const carried = e.stack.filter((s) => s === item).length;
        if (item !== bay.item || carried >= bay.want - bay.have) return 'done';
      }
      if (target.contract && e.stack.filter((s) => s === item).length >= contractNeeds(state, item)) return 'done';
      if (target.statue && e.stack.filter((s) => s === item).length >= monumentNeeds(state, item)) return 'done';
      st.out--;
      if (st.out === 0) st.outItem = null;
      e.stack.push(item);
      events.push({ type: 'itemMoved', item, from: target.lineId, to: place });
      return 'more';
    }
    case 'bay': {
      const def = world.bays.find((b) => b.id === target.bayId)!;
      return loadOrder(def, state.bays[def.id]!, state, events, e.stack, place) ? 'more' : 'done';
    }
    case 'bin': {
      const bin = world.bins.find((b) => b.id === target.binId)!;
      const index = e.stack.lastIndexOf(bin.item);
      if (index < 0 || binRoom(state, bin) <= 0) return 'done';
      e.stack.splice(index, 1);
      state.bins[bin.id]!.count++;
      events.push({ type: 'itemMoved', item: bin.item, from: place, to: bin.id });
      return 'more';
    }
    case 'hopper': {
      const def = world.shredders.find((s) => s.id === target.shredderId)!;
      const machine = state.processors[def.id]!;
      let index = e.stack.length - 1;
      while (index >= 0 && !isShredderInput(e.stack[index]!)) index--;
      if (index < 0 || machine.hopper >= hopperCapacity(def, state)) return 'done';
      const item = e.stack[index]!;
      e.stack.splice(index, 1);
      machine.hopper++;
      if (item === WRECK) machine.wrecks++;
      events.push({ type: 'itemMoved', item, from: place, to: def.id });
      return 'more';
    }
    case 'dealer':
      // Only metal whose bin is full (or that has no bin) is sold; the rest goes on to storage.
      return world.dealer
        ? sellOne(e, state, events, world.dealer.id, (i) => isMetal(i) && !(binFor(world, i) && binRoom(state, binFor(world, i)!) > 0))
        : 'done';
    case 'stall':
      return world.outlet
        ? sellOne(
            e,
            state,
            events,
            world.outlet.id,
            (i) => isProduct(i) && !truckWanting(world, state, i) && contractNeeds(state, i) === 0 && monumentNeeds(state, i) === 0,
          )
        : 'done';
    case 'dock':
      return world.dock && loadContract(state, e.stack, place, world.dock.id, events, true) ? 'more' : 'done';
    case 'monument':
      return world.monument && deliverMonument(state, e.stack, place, world.monument.id, events) ? 'more' : 'done';
  }
}

/** A route to the employee's waiting spot, or undefined when they have none or are already there. */
function pathHome(e: Employee, state: GameState, world: StaffWorld): Vec2[] | undefined {
  const home = staffHome(state, e, world.grid);
  if (!home || Math.hypot(home.x - e.x, home.y - e.y) < 0.5) return undefined;
  return findPath(world.grid, e, home);
}

/** Moves an employee `step` tiles along their route, turning to face the way they go. */
function walk(e: Employee, path: Vec2[], step: number): boolean {
  let moved = false;
  while (step > 0 && path.length > 0) {
    const next = path[0]!;
    const dx = next.x - e.x;
    const dy = next.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) e.facing = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    if (d <= step) {
      e.x = next.x;
      e.y = next.y;
      path.shift();
      step -= d;
    } else {
      e.x += (dx / d) * step;
      e.y += (dy / d) * step;
      step = 0;
    }
    moved = true;
  }
  return moved;
}

/** One tick for every employee: think if idle, walk the route, then work at the destination. */
export function stepStaff(state: GameState, world: StaffWorld, brains: Map<number, Brain>, events: SimEvent[]): boolean {
  let changed = false;
  const dt = 1 / SIM.tickRate;
  for (const e of state.employees) {
    let brain = brains.get(e.id);
    if (!brain) {
      brain = { target: null, path: [], budget: 0, rest: 0 };
      brains.set(e.id, brain);
    }
    if (!e.stack.some(isProduct)) brain.bound = undefined;
    if (brain.target && !stillValid(brain.target, state)) {
      brain.target = null;
      brain.path = [];
    }
    // Out collecting scrap, the lowest job: a few times a second, look up and drop it for an emergency, or,
    // when only helping out (scrap isn't their area), for any better job, so they're back for their own work.
    if (brain.target?.kind === 'piece' && --brain.rest <= 0) {
      brain.rest = STAFF.thinkEveryTicks;
      const helping = !workAreas(state, e).has('scrap');
      const next = chooseTarget(e, state, world, brains, !helping);
      if (next && next.kind !== 'piece') {
        brain.target = null;
        brain.path = [];
        brain.rest = 0;
      }
    }
    if (!brain.target) {
      if (brain.rest > 0) brain.rest--;
      else {
        const target = chooseTarget(e, state, world, brains);
        const to = target && destination(e, target, state, world);
        const path = to && findPath(world.grid, e, to);
        if (target && path) {
          brain.target = target;
          brain.path = path;
          brain.budget = 1;
        } else {
          brain.rest = STAFF.thinkEveryTicks;
          // Nothing to do: walk back to their own area and wait there (still looking for work on the way),
          // rather than standing wherever the last job ended, which bunched idle employees together. Someone
          // holding scrap for a full hopper stays by it.
          if (brain.path.length === 0 && e.stack.length === 0) brain.path = pathHome(e, state, world) ?? [];
        }
      }
      if (!brain.target) {
        changed = walk(e, brain.path, staffSpeed(state) * dt) || changed;
        continue;
      }
    }

    changed = walk(e, brain.path, staffSpeed(state) * dt) || changed;
    if (brain.path.length > 0) continue;

    // Work at the destination, at the same rate the player moves items.
    if (brain.target.kind === 'piece') {
      const piece = state.field.pieces.find((p) => p.id === (brain!.target as { pieceId: number }).pieceId);
      if (piece && Math.hypot(piece.x - e.x, piece.y - e.y) > REACH) {
        brain.path = [{ x: piece.x, y: piece.y }];
        continue;
      }
    }
    brain.budget = Math.min(1, brain.budget + CARRY.transferPerS / SIM.tickRate);
    if (brain.budget < 1) continue;
    brain.budget -= 1;
    if (act(e, brain.target, state, world, events) === 'done') {
      const t = brain.target;
      if (t.kind === 'line' && (t.contract || t.statue) && e.stack.some(isProduct)) brain.bound = t.contract ? 'contract' : 'statue';
      brain.target = null;
      brain.path = [];
    }
    changed = true;
  }
  return changed;
}
