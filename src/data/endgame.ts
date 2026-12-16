// The late game (docs/PROGRESSION.md §9): big contracts at the contract dock, the statue (the grand project)
// and golden wrecks (jackpot scrap). None of it resets anything; it gives the last levels goals you can see.

import type { MetalId, ProductId } from './items';

/** Big contracts: one at a time at the contract dock, for a mix of products. */
export const CONTRACTS = {
  /** The dock opens at this business level. */
  requiresLevel: 6,
  /** How long a contract waits to be filled. */
  durationS: 360,
  /** Seconds between one contract ending and the next arriving. */
  gapS: 60,
  /** The first contract arrives this soon after the dock opens. */
  firstGapS: 15,
  /** A filled contract pays this times its products' stall price. */
  payFactor: 2,
  /** How many different products a contract asks for, by business level. */
  products: [0, 0, 0, 0, 0, 0, 2, 2, 3, 3, 4] as readonly number[],
  /** Roughly what a contract's products are worth at the stall, by business level. */
  value: [0, 0, 0, 0, 0, 0, 1400, 2400, 4000, 6000, 8500] as readonly number[],
  /** Contracts filled for each exclusive look to unlock (LOOK_REWARDS, in order). */
  rewardsAt: [1, 5, 10, 25] as readonly number[],
};

export interface MonumentStage {
  /** Business level before this stage can be built. */
  level: number;
  /** Products delivered to the statue's pad. */
  needs: Readonly<Partial<Record<ProductId, number>>>;
  /** Cash paid once the products are in. */
  cost: number;
}

/**
 * The statue: a giant figure of the player, built in stages on its plot. Each stage needs products, then
 * cash; each built stage raises every product's price for good.
 */
export const MONUMENT = {
  /** Each built stage raises product prices by this share (stall, trucks and contracts). */
  priceBonusPerStage: 0.05,
  stages: [
    { level: 6, needs: { sheet: 30, toolbox: 15 }, cost: 8000 },
    { level: 7, needs: { motor: 20, radiator: 15, wire: 10 }, cost: 20000 },
    { level: 8, needs: { drillBit: 15, bikeFrame: 12 }, cost: 40000 },
    { level: 9, needs: { circuitBoard: 10, watch: 10 }, cost: 70000 },
    { level: 10, needs: { catalyst: 6, jetEngine: 6 }, cost: 120000 },
  ] as readonly MonumentStage[],
};

/** Golden wrecks: now and then a supplier load brings one; shredding it gives a burst of rare metal. */
export const JACKPOT = {
  /** Wrecks only come once this metal is being found. */
  requiresMetal: 'gold' as MetalId,
  /** Chance that a supplier load brings a wreck (never while one is still on the field). */
  chance: 1 / 20,
  /** What shredding one gives, of the metals unlocked; locked metals' share goes to gold. */
  metals: { titanium: 3, gold: 4, platinum: 2 } as Readonly<Partial<Record<MetalId, number>>>,
};
