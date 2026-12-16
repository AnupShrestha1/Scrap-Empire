import { CARRY, SELL_PER_S, STAFF } from '../../data/balance';
import { isMetal, isProduct, isShredderInput, ITEM_IDS, WRECK } from '../../data/items';

/** Shredder tray items, rarest first. */
const PICKUP_ORDER = [...ITEM_IDS].reverse();
import { PURCHASE, requiredLevel, UPGRADES, upgradeCost } from '../../data/upgrades';
import { businessLevel, hireLevel } from '../../data/balance';
import { SIM } from '../../config';
import { binCapacity, carryCapacity, hopperCapacity, priceOf } from '../effective';
import { PLAYER_PLACE, type SimEvent } from '../events';
import { secondsToTicks, type GameState } from '../state';
import { inRect, zoneAt, type BinDef, type CashPadDef, type FactoryDef, type ProcessorDef, type StaffHutDef, type StationDef, type ZoneHit } from '../stations';
import { nextUnbuiltLine } from './manufacturing';
import { loadOrder } from './bays';
import { loadContract } from './contracts';
import { deliverMonument, nextStage, payMonument, stageOpen, stageReady } from './monument';

/**
 * Zones that sell, spend or open something: they wait for PURCHASE.delayS of standing still, shown by a
 * filling ring.
 */
const CHARGED_ZONES: ReadonlySet<string> = new Set(['sell', 'stock', 'buy', 'build', 'hire', 'recipes']);

/**
 * How far (0..1) the player is through the stand-still before a sell, upgrade or build pad acts, or
 * undefined when they aren't waiting on one.
 */
export function padCharge(inter: InteractionState): number | undefined {
  // The statue's pad only waits on the stand-still once its stage's products are in and the cash is due.
  if (inter.zone === 'deliver' && !inter.payDue) return undefined;
  if (!inter.zone || (!CHARGED_ZONES.has(inter.zone) && inter.zone !== 'deliver')) return undefined;
  const fraction = inter.dwell / secondsToTicks(PURCHASE.delayS);
  return fraction < 1 ? Math.max(0, fraction) : undefined;
}

/** Transient interaction bookkeeping; not saved. */
export interface InteractionState {
  /** "stationId:zone" the player stood in last tick. */
  zoneKey: string | null;
  /** The zone part of zoneKey. */
  zone: string | null;
  /** Transfers owed; one item moves each time this reaches 1. */
  budget: number;
  /** Ticks spent in the current zone (cash pads wait before taking money). */
  dwell: number;
  /** Whether a warning was already reported for this visit to the zone. */
  warned: boolean;
  /** On the statue's pad: its stage's products are all in and its cash is due. */
  payDue: boolean;
}

export function newInteractionState(): InteractionState {
  return { zoneKey: null, zone: null, budget: 0, dwell: 0, warned: false, payDue: false };
}

/**
 * Moves items between the player and whatever zone they stand in, or takes payment on a cash pad.
 * Item transfers start the moment the player steps in. Returns true if anything changed.
 */
export function stepInteraction(
  state: GameState,
  stations: readonly StationDef[],
  inter: InteractionState,
  events: SimEvent[],
  /** Whether the player moved this tick; moving restarts the stand-still timer. */
  moved = false,
): boolean {
  const p = state.player;
  const hit = zoneAt(stations, p.x, p.y);
  const key = hit ? `${hit.station.id}:${hit.zone}` : null;
  if (key !== inter.zoneKey) {
    inter.zoneKey = key;
    inter.zone = hit?.zone ?? null;
    inter.budget = 1;
    inter.dwell = 0;
    inter.warned = false;
  } else if (hit) {
    // Items in and out of the bag move fast enough that a full bag fills or empties in CARRY.fillS, however
    // big the bag is (never slower than CARRY.transferPerS), several items in a tick if need be.
    const rate = hit.zone === 'sell' ? SELL_PER_S : Math.max(CARRY.transferPerS, carryCapacity(state) / CARRY.fillS);
    const perTick = rate / SIM.tickRate;
    // Never more than a tick's worth banked up while there's nothing to move (plus the item in progress).
    inter.budget = Math.min(Math.floor(perTick) + 1, inter.budget + perTick);
    // The stand-still timer only runs while the player is actually standing still.
    inter.dwell = moved ? 0 : inter.dwell + 1;
  }
  inter.payDue = false;
  if (!hit) return false;
  if (hit.zone === 'deliver') return stepMonumentPad(state, stations, hit, inter, events);
  if (hit.zone === 'buy') return stepPurchase(state, hit.station, inter, events);
  if (hit.zone === 'build') return stepBuild(state, hit.station, inter, events);
  if (hit.zone === 'buildMachine') return stepBuildMachine(state, hit.station, inter, events);
  if (hit.zone === 'hire') return stepHire(state, hit.station, inter, events);
  // The recipe pad does nothing (and isn't drawn) until the factory has a line to choose for.
  if (hit.zone === 'recipes' && hit.station.kind === 'factory' && !hit.station.lines.some((l) => state.lines[l.id]?.built)) return false;
  if (hit.zone === 'recipes' || hit.zone === 'stock') {
    // Opens a card once per visit (choosing products, or what to sell from storage); the choice comes
    // back through Simulation.setLineProduct or Simulation.sellStock.
    if (inter.dwell >= secondsToTicks(PURCHASE.delayS) && !inter.warned) {
      events.push({ type: hit.zone === 'recipes' ? 'recipesOpen' : 'stockOpen', station: hit.station.id });
      inter.warned = true;
    }
    return false;
  }
  let changed = false;
  while (inter.budget >= 1 && transferOne(state, stations, hit, inter, events)) {
    inter.budget -= 1;
    changed = true;
  }
  return changed;
}

/**
 * Takes the whole of a payment at once, after the player has stood still briefly. Nothing is taken
 * unless the player can pay everything still owed, so cash is never tied up in a half-paid purchase;
 * they're warned once per visit instead. Returns the amount taken (0 if none).
 */
function takePayment(state: GameState, inter: InteractionState, events: SimEvent[], cost: number, paid: number): number {
  if (inter.dwell < secondsToTicks(PURCHASE.delayS)) return 0;
  const owed = cost - paid;
  if (state.money < owed) {
    if (!inter.warned) events.push({ type: 'needCash', amount: owed });
    inter.warned = true;
    return 0;
  }
  // The whole price at once (the user asked for instant purchases, not a slow pour).
  state.money -= owed;
  return owed;
}

/** Reports, once per visit and after the usual stand-still, why a pad won't take money yet. */
function warnLocked(inter: InteractionState, events: SimEvent[], why: { level?: number; line?: string }): false {
  if (inter.dwell >= secondsToTicks(PURCHASE.delayS) && !inter.warned) {
    events.push({ type: 'locked', ...why });
    inter.warned = true;
  }
  return false;
}

/**
 * The statue's pad: products the stage needs come off the player's stack as on any drop-off; once they're all
 * in, its cash is taken after the usual stand-still, like a purchase.
 */
function stepMonumentPad(
  state: GameState,
  stations: readonly StationDef[],
  hit: Extract<ZoneHit, { zone: 'deliver' }>,
  inter: InteractionState,
  events: SimEvent[],
): boolean {
  let changed = false;
  while (inter.budget >= 1 && transferOne(state, stations, hit, inter, events)) {
    inter.budget -= 1;
    changed = true;
  }
  if (!stageReady(state)) {
    // Something to say once per visit: the stage isn't open yet, or the player carries nothing it needs.
    const stage = nextStage(state);
    if (stage && !stageOpen(state)) warnLocked(inter, events, { level: stage.level });
    return changed;
  }
  inter.payDue = true;
  const stage = nextStage(state)!;
  const pay = takePayment(state, inter, events, stage.cost, state.monument.paid);
  if (pay === 0) return changed;
  payMonument(state, pay, events);
  return true;
}

/** Pays for the pad's upgrade, all at once after the stand-still. */
function stepPurchase(state: GameState, pad: CashPadDef, inter: InteractionState, events: SimEvent[]): boolean {
  const id = pad.upgrade;
  const level = state.upgrades[id];
  const def = UPGRADES[id];
  if (level >= def.maxLevel) return false;
  const gate = requiredLevel(id, level);
  if (gate && businessLevel(state.earned) < gate) return warnLocked(inter, events, { level: gate });
  if (def.requiresLine && !state.lines[def.requiresLine]?.built) return warnLocked(inter, events, { line: def.requiresLine });
  const cost = upgradeCost(id, level);
  const pay = takePayment(state, inter, events, cost, state.upgradePaid[id]);
  if (pay === 0) return false;
  state.upgradePaid[id] += pay;
  if (state.upgradePaid[id] >= cost) {
    state.upgrades[id] = level + 1;
    state.upgradePaid[id] = 0;
    events.push({ type: 'upgraded', upgrade: id, level: level + 1 });
    // Staying on the pad buys the next level, after a breath.
    inter.dwell = secondsToTicks(PURCHASE.delayS) - secondsToTicks(PURCHASE.nextLevelPauseS);
  }
  return true;
}

/** Pays for the next employee; when paid, they appear at the hut. */
function stepHire(state: GameState, hut: StaffHutDef, inter: InteractionState, events: SimEvent[]): boolean {
  const count = state.employees.length;
  const cost = STAFF.costs[count];
  if (cost === undefined) return false;
  const gate = hireLevel(count);
  if (businessLevel(state.earned) < gate) return warnLocked(inter, events, { level: gate });
  // A free hire (the first) only waits for the stand-still.
  const pay = cost === 0 ? 0 : takePayment(state, inter, events, cost, state.hirePaid);
  if (cost > 0 && pay === 0) return false;
  if (cost === 0 && inter.dwell < secondsToTicks(PURCHASE.delayS)) return false;
  state.hirePaid += pay;
  if (state.hirePaid >= cost) {
    const z = hut.zones.hire;
    const id = state.employees.reduce((m, e) => Math.max(m, e.id + 1), 0);
    state.employees.push({ id, x: z.x + z.w / 2 + (count % 2) * 0.3, y: z.y + 0.5, facing: 'down', stack: [] });
    state.hirePaid = 0;
    events.push({ type: 'hired', count: count + 1 });
    inter.dwell = secondsToTicks(PURCHASE.delayS) - secondsToTicks(PURCHASE.nextLevelPauseS);
  }
  return true;
}

/** Pays for a machine bought later (the second shredder) on its build pad. */
function stepBuildMachine(state: GameState, def: ProcessorDef, inter: InteractionState, events: SimEvent[]): boolean {
  const machine = state.processors[def.id]!;
  if (machine.built || !def.build) return false;
  if (businessLevel(state.earned) < def.build.requiresLevel) return warnLocked(inter, events, { level: def.build.requiresLevel });
  const pay = takePayment(state, inter, events, def.build.cost, state.buildPaid[def.id] ?? 0);
  if (pay === 0) return false;
  state.buildPaid[def.id] = (state.buildPaid[def.id] ?? 0) + pay;
  if (state.buildPaid[def.id]! >= def.build.cost) {
    machine.built = true;
    state.buildPaid[def.id] = 0;
    events.push({ type: 'built', station: def.id });
  }
  return true;
}

/** Pays for the factory's next production line. */
function stepBuild(state: GameState, factory: FactoryDef, inter: InteractionState, events: SimEvent[]): boolean {
  const line = nextUnbuiltLine(factory, state);
  if (!line) return false;
  if (line.requiresLevel && businessLevel(state.earned) < line.requiresLevel) {
    return warnLocked(inter, events, { level: line.requiresLevel });
  }
  const pay = takePayment(state, inter, events, line.buildCost, state.buildPaid[line.id]!);
  if (pay === 0) return false;
  state.buildPaid[line.id]! += pay;
  if (state.buildPaid[line.id]! >= line.buildCost) {
    state.lines[line.id]!.built = true;
    state.buildPaid[line.id] = 0;
    events.push({ type: 'built', station: line.id });
    // Staying on the pad moves on to the next line, after a breath.
    inter.dwell = secondsToTicks(PURCHASE.delayS) - secondsToTicks(PURCHASE.nextLevelPauseS);
  }
  return true;
}

function transferOne(
  state: GameState,
  stations: readonly StationDef[],
  hit: Exclude<ZoneHit, { zone: 'buy' | 'build' | 'buildMachine' | 'hire' | 'recipes' | 'stock' }>,
  inter: InteractionState,
  events: SimEvent[],
): boolean {
  const stack = state.player.stack;
  const room = stack.length < carryCapacity(state);
  const id = hit.station.id;

  switch (hit.zone) {
    case 'input': {
      const machine = state.processors[id]!;
      if (!machine.built) return false;
      // Scrap, or a golden wreck (it goes in as one piece of scrap, and pays out its burst when shredded).
      let index = stack.length - 1;
      while (index >= 0 && !isShredderInput(stack[index]!)) index--;
      if (index < 0 || machine.hopper >= hopperCapacity(hit.station, state)) return false;
      const item = stack[index]!;
      stack.splice(index, 1);
      machine.hopper++;
      if (item === WRECK) machine.wrecks++;
      events.push({ type: 'itemMoved', item, from: PLAYER_PLACE, to: id });
      return true;
    }

    case 'contract':
      return loadContract(state, stack, PLAYER_PLACE, id, events);

    case 'deliver':
      return deliverMonument(state, stack, PLAYER_PLACE, id, events);

    case 'output': {
      const machine = state.processors[id]!;
      if (!machine.built) return false;
      if (!room) return false;
      // The rarest metal first: a full bag should hold the platinum, not the iron.
      const item = PICKUP_ORDER.find((i) => machine.tray[i] > 0);
      if (!item) return false;
      machine.tray[item]--;
      stack.push(item);
      events.push({ type: 'itemMoved', item, from: id, to: PLAYER_PLACE });
      return true;
    }

    case 'lineOutput': {
      const line = state.lines[hit.line.id]!;
      if (!room || line.out === 0 || !line.outItem) return false;
      line.out--;
      stack.push(line.outItem);
      events.push({ type: 'itemMoved', item: line.outItem, from: hit.line.id, to: PLAYER_PLACE });
      if (line.out === 0) line.outItem = null;
      return true;
    }

    case 'load':
      return loadOrder(hit.station, state.bays[id]!, state, events);

    case 'sell': {
      // Selling can't be undone, so like cash pads it waits until the player stands still. The Scrap
      // Dealer buys raw metal; the stall (outlet) buys products.
      if (inter.dwell < secondsToTicks(PURCHASE.delayS)) return false;
      const wanted = hit.station.kind === 'dealer' ? isMetal : isProduct;
      let index = stack.length - 1;
      while (index >= 0 && !wanted(stack[index]!)) index--;
      if (index < 0) return false;
      const item = stack[index]!;
      const value = priceOf(item, state);
      stack.splice(index, 1);
      state.money += value;
      state.earned += value;
      events.push({ type: 'sold', station: id, item, value });
      return true;
    }

    case 'deposit': {
      // Whichever of the bins around the player takes something they carry (the top-most such item).
      const bins = stations.filter((s): s is BinDef => s.kind === 'bin' && inRect(s.zones.deposit, state.player.x, state.player.y));
      for (let index = stack.length - 1; index >= 0; index--) {
        const bin = bins.find((b) => b.item === stack[index]);
        if (!bin) continue;
        if (state.bins[bin.id]!.count >= binCapacity(bin, state)) {
          if (!inter.warned) events.push({ type: 'storageFull', station: bin.id, item: bin.item });
          inter.warned = true;
          continue;
        }
        stack.splice(index, 1);
        state.bins[bin.id]!.count++;
        events.push({ type: 'itemMoved', item: bin.item, from: PLAYER_PLACE, to: bin.id });
        return true;
      }
      return false;
    }
  }
}
