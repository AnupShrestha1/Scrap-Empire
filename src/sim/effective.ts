// Values after upgrades. Systems and views read these instead of the raw balance numbers.
import { businessLevel, CARRY, FIELD, METAL_FINDS, PRICES, SHREDDER, STAFF, SUPPLIER } from '../data/balance';
import { JACKPOT, MONUMENT } from '../data/endgame';
import { isMetal, isProduct, METALS, type ItemId, type MetalId, type ProductId } from '../data/items';
import { RECIPES, recipeMetals } from '../data/recipes';
import { UPGRADE_EFFECTS as FX } from '../data/upgrades';
import { secondsToTicks, type GameState, type ProcessorState } from './state';
import type { BinDef, FactoryDef, ProcessorDef, StationDef } from './stations';
import { stationLevel } from '../data/unlocks';

export function carryCapacity(state: GameState): number {
  return CARRY.capacity + FX.carryPerLevel * state.upgrades.carry;
}

export function magnetRadius(state: GameState): number {
  return FIELD.magnetRadius + FX.magnetPerLevel * state.upgrades.magnet;
}

/** How fast employees walk, in tiles per second. */
export function staffSpeed(state: GameState): number {
  return STAFF.speed + FX.staffSpeedPerLevel * state.upgrades.staffSpeed;
}

/** How many items each employee carries. */
export function staffCapacity(state: GameState): number {
  return STAFF.capacity + FX.staffCarryPerLevel * state.upgrades.staffCarry;
}

/** Scrap an employee carries at once: scrap is light, so twice their usual load (it kept the shredders fed). */
export function staffScrapCapacity(state: GameState): number {
  return staffCapacity(state) * STAFF.scrapLoad;
}

/**
 * Whether a station is open: unlocked by business level (unlocks.ts), and for a bin, its metal unlocked
 * too. Stations that aren't open aren't drawn, solid or usable.
 */
export function stationOpen(def: StationDef, state: GameState): boolean {
  if (def.kind === 'bin') return metalUnlocked(def.item, state);
  return businessLevel(state.earned) >= stationLevel(def.id);
}

/** A processor's hopper space after Shredder capacity upgrades. */
export function hopperCapacity(def: ProcessorDef, state: GameState): number {
  return def.recipe.hopper + FX.hopperPerLevel * state.upgrades.shredderCapacity;
}

/** A processor's output tray space after Shredder capacity upgrades. */
export function trayCapacity(def: ProcessorDef, state: GameState): number {
  return def.recipe.tray + FX.trayPerLevel * state.upgrades.shredderCapacity;
}

export function binCapacity(def: BinDef, state: GameState): number {
  return def.capacity + FX.binPerLevel * state.upgrades.binSize;
}

/**
 * A metal the player carries but can't store, because its storage (in the yard) is full; null if none.
 * The hint arrow then points at the Scrap Dealer, where it can be sold.
 */
export function unstorableMetal(state: GameState, stations: readonly StationDef[]): MetalId | null {
  for (const item of state.player.stack) {
    if (!isMetal(item)) continue;
    const bin = stations.find((s): s is BinDef => s.kind === 'bin' && s.item === item);
    const stored = bin && state.bins[bin.id];
    if (bin && stored && stored.count >= binCapacity(bin, state)) return item;
  }
  return null;
}

/** Cycle length after the speed upgrade; the first few scraps of a game go faster (a warm start). */
export function processorCycleTicks(def: ProcessorDef, state: GameState, machine?: ProcessorState): number {
  const level = def.speedUpgrade ? state.upgrades[def.speedUpgrade] : 0;
  const warm = machine && def.recipe === SHREDDER && machine.shredded < SHREDDER.warmCount;
  return secondsToTicks((warm ? SHREDDER.warmCycleS : def.recipe.cycleS) * FX.shredderCycleFactor ** level);
}

/** Even Supply levels that still shorten the wait between trucks; past these, even levels add scrap too. */
const SUPPLY_WAIT_STEPS = Math.ceil((SUPPLIER.intervalS - FX.supplyMinIntervalS) / FX.supplyIntervalPerStepS);

export function supplyLoad(state: GameState): number {
  const level = state.upgrades.supply;
  const extra = Math.max(0, Math.floor(level / 2) - SUPPLY_WAIT_STEPS);
  return SUPPLIER.load + FX.supplyLoadPerStep * (Math.ceil(level / 2) + extra);
}

export function supplyIntervalS(state: GameState): number {
  const shorter = FX.supplyIntervalPerStepS * Math.min(SUPPLY_WAIT_STEPS, Math.floor(state.upgrades.supply / 2));
  return Math.max(FX.supplyMinIntervalS, SUPPLIER.intervalS - shorter);
}

/** Whether the next Supply level makes trucks come sooner (rather than bring more scrap). */
export function nextSupplyIsSooner(state: GameState): boolean {
  const next = state.upgrades.supply + 1;
  return next % 2 === 0 && next / 2 <= SUPPLY_WAIT_STEPS;
}

/** The metal the next Extraction level unlocks, if it unlocks one. */
export function nextExtractionMetal(state: GameState): MetalId | undefined {
  const next = state.upgrades.extraction + 1;
  return METALS.find((m) => METAL_FINDS[m].extraction === next);
}

/** Whether the shredder can turn up this metal yet (by business level or Extraction level). */
export function metalUnlocked(metal: MetalId, state: GameState): boolean {
  const find = METAL_FINDS[metal];
  if (find.extraction !== undefined) return state.upgrades.extraction >= find.extraction;
  return businessLevel(state.earned) >= (find.businessLevel ?? 1);
}

export function unlockedMetals(state: GameState): MetalId[] {
  return METALS.filter((m) => metalUnlocked(m, state));
}

/**
 * What one scrap gives: `iron` is an amount (fractions carry over between cycles), `chances` the odds of
 * each rarer metal turning up. Yield raises everything; every Extraction level past a metal's unlock
 * raises its chance.
 */
export function shredderFinds(state: GameState): { iron: number; chances: Partial<Record<MetalId, number>> } {
  const scale = 1 + FX.yieldPerLevel * state.upgrades.shredderYield;
  const chances: Partial<Record<MetalId, number>> = {};
  for (const metal of METALS) {
    if (metal === 'iron' || !metalUnlocked(metal, state)) continue;
    const find = METAL_FINDS[metal];
    const levels = Math.max(0, state.upgrades.extraction - (find.extraction ?? 0));
    chances[metal] = Math.min(1, (find.chance + find.perLevel * levels) * scale);
  }
  return { iron: METAL_FINDS.iron.chance * scale, chances };
}

/** A product can be made once every metal in its recipe is unlocked. */
export function productUnlocked(product: ProductId, state: GameState): boolean {
  return recipeMetals(product).every((m) => metalUnlocked(m, state));
}

/** Batch time for a product after the factory's line speed upgrade. */
export function lineBatchTicks(factory: FactoryDef, product: ProductId, state: GameState): number {
  const level = factory.speedUpgrade ? state.upgrades[factory.speedUpgrade] : 0;
  return secondsToTicks(RECIPES[product].batchS * FX.lineCycleFactor ** level);
}

/**
 * What an item sells for now: metals at the Scrap Dealer's price; products at the stall's, raised by each
 * stage of the statue built (data/endgame.ts MONUMENT).
 */
export function priceOf(item: ItemId, state: GameState): number {
  if (!isProduct(item)) return PRICES[item];
  return Math.round(PRICES[item] * (1 + MONUMENT.priceBonusPerStage * state.monument.stage));
}

/** What a golden wreck gives now: JACKPOT.metals for the unlocked metals, with locked metals' share as gold. */
export function jackpotBurst(state: GameState): Partial<Record<MetalId, number>> {
  const burst: Partial<Record<MetalId, number>> = {};
  for (const [metal, n] of Object.entries(JACKPOT.metals) as [MetalId, number][]) {
    const to: MetalId = metalUnlocked(metal, state) ? metal : 'gold';
    burst[to] = (burst[to] ?? 0) + n;
  }
  return burst;
}
