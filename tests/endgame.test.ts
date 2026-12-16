import { describe, expect, it } from 'vitest';
import { BUSINESS_LEVELS, PRICES, SHREDDER } from '../src/data/balance';
import { CONTRACTS, JACKPOT, MONUMENT } from '../src/data/endgame';
import { STATIONS, YARD } from '../src/data/layout';
import { parseGrid } from '../src/sim/grid';
import { findPath } from '../src/sim/path';
import { PIECE_KINDS, WRECK_KIND } from '../src/data/scrap';
import { TICK_MS } from '../src/config';
import { GOLD, LOOK_REWARDS, lookRewardNeeds } from '../src/data/looks';
import { WRECK } from '../src/data/items';
import { MIGRATIONS } from '../src/save/migrations';
import { jackpotBurst, priceOf, productUnlocked } from '../src/sim/effective';
import type { SimEvent } from '../src/sim/events';
import { Simulation } from '../src/sim/simulation';
import { createNewGame, isGameState, newProcessorState, secondsToTicks, type GameState } from '../src/sim/state';
import type { ProcessorDef } from '../src/sim/stations';
import { contractNeeds, loadContract, stepContract } from '../src/sim/systems/contracts';
import { deliverMonument, monumentNeeds, nextStage, payMonument, stageOpen, stageReady } from '../src/sim/systems/monument';
import { stepProcessor } from '../src/sim/systems/processing';

const grid = parseGrid(YARD, STATIONS);

function atLevel(level: number): GameState {
  const state = createNewGame(grid, STATIONS);
  state.earned = BUSINESS_LEVELS[level - 1]!;
  return state;
}

/** Runs the contract cycle until a contract is waiting at the dock. */
function openContract(state: GameState, events: SimEvent[] = []): void {
  for (let i = 0; i < secondsToTicks(CONTRACTS.firstGapS + 5) && state.contract.phase !== 'active'; i++) stepContract(state, events);
}

describe('save migration to v17', () => {
  it('adds the late game to a v16 save', () => {
    const v17 = createNewGame(grid, STATIONS) as unknown as Record<string, unknown>;
    const v16 = structuredClone(v17);
    delete v16.contract;
    delete v16.contractsDone;
    delete v16.monument;
    for (const p of Object.values(v16.processors as Record<string, Record<string, unknown>>)) {
      delete p.wrecks;
      delete (p.tray as Record<string, unknown>).wreck;
      delete (p.carry as Record<string, unknown>).wreck;
    }
    const migrated = MIGRATIONS[16]!(v16);
    expect(isGameState(migrated)).toBe(true);
    expect((migrated as GameState).monument.stage).toBe(0);
  });
});

describe('contracts', () => {
  it('stay closed below their level', () => {
    const state = atLevel(CONTRACTS.requiresLevel - 1);
    openContract(state);
    expect(state.contract.phase).toBe('closed');
  });

  it('ask for several unlocked products, then pay double and count towards looks when filled', () => {
    const state = atLevel(CONTRACTS.requiresLevel);
    const events: SimEvent[] = [];
    openContract(state, events);
    expect(state.contract.phase).toBe('active');
    const wants = Object.entries(state.contract.wants);
    expect(wants.length).toBe(CONTRACTS.products[CONTRACTS.requiresLevel]);
    for (const [product, n] of wants) {
      expect(productUnlocked(product as never, state)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(2);
    }
    expect(events.some((e) => e.type === 'contractArrived')).toBe(true);

    const stack = wants.flatMap(([p, n]) => Array<string>(n).fill(p)) as GameState['player']['stack'];
    const worth = wants.reduce((a, [p, n]) => a + PRICES[p as never] * n, 0);
    const money = state.money;
    const earned = state.earned;
    while (loadContract(state, stack, 'player', 'contract-dock', events));
    expect(stack).toEqual([]);
    expect(state.money - money).toBe(worth * CONTRACTS.payFactor);
    expect(state.earned - earned).toBe(worth);
    expect(state.contractsDone).toBe(1);
    expect(events.find((e) => e.type === 'contractDone')).toMatchObject({ count: 1, reward: 0 });
    expect(state.contract.phase).toBe('gap');
  });

  it('take only what they want, and pay the normal price for what was loaded if they run out', () => {
    const state = atLevel(CONTRACTS.requiresLevel);
    openContract(state);
    const [product] = Object.keys(state.contract.wants) as (keyof typeof PRICES)[];
    const stack = [product!, 'iron', product!] as GameState['player']['stack'];
    loadContract(state, stack, 'player', 'contract-dock', []);
    expect(stack).toEqual([product, 'iron']);
    expect(contractNeeds(state, 'iron')).toBe(0);

    const money = state.money;
    const events: SimEvent[] = [];
    for (let i = 0; i < secondsToTicks(CONTRACTS.durationS) && state.contract.phase === 'active'; i++) stepContract(state, events);
    expect(state.contract.phase).toBe('gap');
    expect(state.money - money).toBe(PRICES[product!]);
    expect(state.contractsDone).toBe(0);
    expect(events.some((e) => e.type === 'contractExpired')).toBe(true);
  });

  it('unlock exclusive looks at set counts', () => {
    expect(lookRewardNeeds('hatColor', GOLD, CONTRACTS.rewardsAt)).toBe(CONTRACTS.rewardsAt[0]);
    expect(lookRewardNeeds('hat', 'laurel', CONTRACTS.rewardsAt)).toBe(CONTRACTS.rewardsAt[LOOK_REWARDS.length - 1]);
    expect(lookRewardNeeds('hat', 'none', CONTRACTS.rewardsAt)).toBe(0);
  });
});

describe('the statue', () => {
  it('builds stage by stage from products and cash, raising product prices', () => {
    const state = atLevel(MONUMENT.stages[0]!.level);
    expect(stageOpen(state)).toBe(true);
    const stage = nextStage(state)!;
    const stack = Object.entries(stage.needs).flatMap(([p, n]) => Array<string>(n + 1).fill(p)) as GameState['player']['stack'];
    while (deliverMonument(state, stack, 'player', 'monument', []));
    // One spare of each is left: the stage takes only what it needs.
    expect(stack.length).toBe(Object.keys(stage.needs).length);
    expect(stageReady(state)).toBe(true);
    expect(monumentNeeds(state, 'sheet')).toBe(0);

    const before = priceOf('sheet', state);
    const events: SimEvent[] = [];
    expect(payMonument(state, stage.cost - 1, events)).toBe(false);
    expect(payMonument(state, 1, events)).toBe(true);
    expect(state.monument.stage).toBe(1);
    expect(events).toContainEqual({ type: 'monumentBuilt', stage: 1 });
    expect(priceOf('sheet', state)).toBe(Math.round(before * (1 + MONUMENT.priceBonusPerStage)));
    expect(priceOf('iron', state)).toBe(PRICES.iron);
    // The next stage waits for its level.
    expect(stageOpen(state)).toBe(false);
  });
});

describe('the golden wreck', () => {
  const shredder = STATIONS.find((s): s is ProcessorDef => s.kind === 'processor')!;

  it('pays a burst of rare metal when shredded, with locked metals as gold', () => {
    const state = atLevel(8);
    const burst = jackpotBurst(state);
    const total = Object.values(JACKPOT.metals).reduce((a, b) => a + b, 0);
    expect(Object.values(burst).reduce((a, b) => a + b, 0)).toBe(total);

    const machine = newProcessorState();
    machine.built = true;
    machine.hopper = 1;
    machine.wrecks = 1;
    const events: SimEvent[] = [];
    const cycle = secondsToTicks(SHREDDER.cycleS);
    for (let i = 0; i <= cycle + 1; i++) stepProcessor(shredder, machine, cycle, events, { iron: 0, chances: {} }, () => 1, 999, burst);
    expect(machine.wrecks).toBe(0);
    for (const [metal, n] of Object.entries(burst)) expect(machine.tray[metal as never]).toBe(n);
    expect(events.some((e) => e.type === 'jackpot')).toBe(true);
  });

  it('turns up on the dump site once gold is found, at most one at a time', () => {
    const state = createNewGame(grid, STATIONS);
    state.earned = BUSINESS_LEVELS[9]!;
    state.upgrades.extraction = 9;
    const sim = new Simulation(state, grid, STATIONS, 'dump');
    let seen = 0;
    for (let i = 0; i < 20 * 60 * 20 && seen === 0; i++) {
      sim.advance(TICK_MS);
      seen = sim.state.field.pieces.filter((p) => p.kind === WRECK_KIND).length;
    }
    expect(seen).toBe(1);
    expect(PIECE_KINDS[WRECK_KIND]!.item).toBe(WRECK);
  });
});

describe('late-game stations in the yard', () => {
  it('have pads the player can walk to from the start, off the walking routes', () => {
    const dock = STATIONS.find((s) => s.kind === 'dock')!;
    const plot = STATIONS.find((s) => s.kind === 'monument')!;
    const pads = [dock.kind === 'dock' ? dock.zones.load : null, plot.kind === 'monument' ? plot.zones.deliver : null];
    for (const pad of pads) {
      const to = { x: pad!.x + pad!.w / 2, y: pad!.y + 0.5 };
      expect(findPath(grid, grid.playerStart, to), JSON.stringify(pad)).toBeTruthy();
    }
  });
});
