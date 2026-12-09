import { describe, expect, it } from 'vitest';
import { BUSINESS_LEVELS, CARRY, SHREDDER, SUPPLIER } from '../src/data/balance';
import { STATIONS, YARD } from '../src/data/layout';
import { OBJECTIVES, rotatingGoal } from '../src/data/objectives';
import { currentObjective } from '../src/sim/systems/objectives';
import { PURCHASE, UPGRADE_EFFECTS, UPGRADES, upgradeCost } from '../src/data/upgrades';
import { memoryStorage } from '../src/platform/memoryStorage';
import { MIGRATIONS, SAVE_VERSION, migrate } from '../src/save/migrations';
import { SAVE_KEYS, SaveManager } from '../src/save/saveManager';
import { carryCapacity, processorCycleTicks, supplyIntervalS, supplyLoad } from '../src/sim/effective';
import type { SimEvent } from '../src/sim/events';
import { parseGrid } from '../src/sim/grid';
import { createNewGame, isGameState, sanitizeState, secondsToTicks, type GameState } from '../src/sim/state';
import type { ProcessorDef } from '../src/sim/stations';
import { newInteractionState, stepInteraction } from '../src/sim/systems/interaction';
import { stepObjectives } from '../src/sim/systems/objectives';

const grid = parseGrid(YARD, STATIONS);
const shredder = STATIONS.find((s): s is ProcessorDef => s.kind === 'processor')!;
const carryPad = STATIONS.find((s) => s.id === 'pad-carry')!;

/** Stands on the carry pad for up to `ticks`, stopping early once `until` holds. */
function standOnCarryPad(state: GameState, ticks: number, events: SimEvent[] = [], until = () => false) {
  const inter = newInteractionState();
  state.player.x = carryPad.rect.x + 0.5;
  state.player.y = carryPad.rect.y + 0.5;
  for (let i = 0; i < ticks && !until(); i++) stepInteraction(state, STATIONS, inter, events);
  return events;
}

describe('upgrade effects', () => {
  it('raise carry capacity, shredder speed and supply as levels rise', () => {
    const state = createNewGame(grid, STATIONS);
    expect(carryCapacity(state)).toBe(CARRY.capacity);
    state.upgrades.carry = 2;
    expect(carryCapacity(state)).toBe(CARRY.capacity + 2 * UPGRADE_EFFECTS.carryPerLevel);

    const base = processorCycleTicks(shredder, state);
    state.upgrades.shredderSpeed = 3;
    expect(processorCycleTicks(shredder, state)).toBeLessThan(base);

    state.upgrades.supply = 1;
    expect(supplyLoad(state)).toBe(SUPPLIER.load + UPGRADE_EFFECTS.supplyLoadPerStep);
    expect(supplyIntervalS(state)).toBe(SUPPLIER.intervalS);
    state.upgrades.supply = 2;
    expect(supplyIntervalS(state)).toBe(SUPPLIER.intervalS - UPGRADE_EFFECTS.supplyIntervalPerStepS);
    state.upgrades.supply = 99;
    expect(supplyIntervalS(state)).toBe(UPGRADE_EFFECTS.supplyMinIntervalS);
  });

  it('every Supply level brings more scrap or brings it sooner', () => {
    const state = createNewGame(grid, STATIONS);
    const perSecond = () => supplyLoad(state) / supplyIntervalS(state);
    for (let level = 1; level <= UPGRADES.supply.maxLevel; level++) {
      state.upgrades.supply = level - 1;
      const before = perSecond();
      state.upgrades.supply = level;
      expect(perSecond(), `Supply level ${level}`).toBeGreaterThan(before);
    }
  });

  it('cost more each level', () => {
    expect(upgradeCost('carry', 0)).toBe(UPGRADES.carry.cost);
    expect(upgradeCost('carry', 1)).toBeGreaterThan(upgradeCost('carry', 0));
  });
});

describe('cash pads', () => {
  it('ignore the player walking straight across', () => {
    const state = createNewGame(grid, STATIONS);
    state.money = 100;
    standOnCarryPad(state, secondsToTicks(PURCHASE.delayS) - 1);
    expect(state.money).toBe(100);
  });

  it('take payment over time and apply the upgrade when paid', () => {
    const state = createNewGame(grid, STATIONS);
    state.money = 100;
    const events = standOnCarryPad(state, secondsToTicks(PURCHASE.delayS) + 2, [], () => state.upgrades.carry === 1);
    expect(state.upgrades.carry).toBe(1);
    expect(state.money).toBe(100 - UPGRADES.carry.cost);
    expect(events.some((e) => e.type === 'upgraded')).toBe(true);
  });

  it('take no money until the player can pay the whole price', () => {
    const state = createNewGame(grid, STATIONS);
    state.money = UPGRADES.carry.cost - 1;
    const events = standOnCarryPad(state, secondsToTicks(5));
    expect(state.money).toBe(UPGRADES.carry.cost - 1);
    expect(state.upgradePaid.carry).toBe(0);
    expect(state.upgrades.carry).toBe(0);
    expect(events.filter((e) => e.type === 'needCash')).toEqual([{ type: 'needCash', amount: UPGRADES.carry.cost }]);

    state.money = 100;
    standOnCarryPad(state, secondsToTicks(PURCHASE.delayS) + 2, [], () => state.upgrades.carry === 1);
    expect(state.upgrades.carry).toBe(1);
    expect(state.money).toBe(100 - UPGRADES.carry.cost);
  });

  it('keep buying the next level after a pause while the player stays', () => {
    const state = createNewGame(grid, STATIONS);
    state.money = 1000;
    standOnCarryPad(state, secondsToTicks(10));
    expect(state.upgrades.carry).toBeGreaterThan(1);
  });

  it('stop at the maximum level', () => {
    const state = createNewGame(grid, STATIONS);
    state.upgrades.carry = UPGRADES.carry.maxLevel;
    state.money = 10_000;
    standOnCarryPad(state, secondsToTicks(5));
    expect(state.money).toBe(10_000);
  });
});

describe('objectives', () => {
  it('advance on matching events and pay their reward', () => {
    const state = createNewGame(grid, STATIONS);
    const out: SimEvent[] = [];
    stepObjectives(state, [{ type: 'itemMoved', item: 'scrap', from: 'truck', to: 'pile' }], out);
    expect(state.objectives.index).toBe(0);
    stepObjectives(state, [{ type: 'itemMoved', item: 'scrap', from: 'dump', to: 'player' }], out);
    expect(state.objectives.index).toBe(1);
    expect(state.money).toBe(OBJECTIVES[0]!.reward);
    expect(out).toContainEqual({ type: 'objectiveDone', objective: 'pickScrap', reward: OBJECTIVES[0]!.reward });
  });

  it('skip objectives that are already done, such as an upgrade bought early', () => {
    const state = createNewGame(grid, STATIONS);
    state.objectives.index = OBJECTIVES.findIndex((o) => o.id === 'buyCarry');
    state.upgrades.carry = 1;
    stepObjectives(state, [], []);
    expect(OBJECTIVES[state.objectives.index]?.id).toBe('shred20');
  });

  it('count shredded scrap through a real processing cycle', () => {
    const state = createNewGame(grid, STATIONS);
    state.objectives.index = OBJECTIVES.findIndex((o) => o.id === 'shred20');
    const events: SimEvent[] = [{ type: 'processed', station: 'shredder', item: SHREDDER.input }];
    stepObjectives(state, events, []);
    expect(state.objectives.progress).toBe(1);
  });
});

describe('save v3 → v4', () => {
  it('keeps cash and adds upgrades and objectives', () => {
    const store = memoryStorage();
    const v3 = { ...createNewGame(grid, STATIONS), money: 42 } as Record<string, unknown>;
    for (const key of ['earned', 'upgrades', 'upgradePaid', 'objectives']) delete v3[key];
    store.setItem(SAVE_KEYS.main, JSON.stringify({ v: 3, savedAt: 0, state: v3 }));

    const loaded = new SaveManager(store, isGameState).load();
    expect(loaded).not.toBeNull();
    const state = sanitizeState(loaded!.state, grid, STATIONS);
    expect(state.money).toBe(42);
    expect(state.earned).toBe(42);
    expect(state.upgrades.carry).toBe(0);
    expect(state.upgrades.extraction).toBe(0);
    expect(state.objectives).toEqual({ index: 0, progress: 0 });
  });
});

describe('rotating goals', () => {
  it('follow the objective chain, growing each round', () => {
    const state = createNewGame(grid, STATIONS);
    state.objectives.index = OBJECTIVES.length;
    const first = currentObjective(state)!;
    expect(first.id).toBe('goalOrders');
    state.objectives.index = OBJECTIVES.length + 5;
    const again = currentObjective(state)!;
    expect(again.id).toBe('goalOrders');
    expect(again.target).toBeGreaterThan(first.target);
    expect(again.reward).toBeGreaterThan(first.reward);
  });

  it('close rounds 1, 3 and 5 with the next level-up, then go on without', () => {
    const ids = Array.from({ length: 31 }, (_, n) => rotatingGoal(n, 7).id);
    const round = ['goalOrders', 'goalShred', 'goalProducts', 'goalRare'];
    expect(ids.slice(0, 5)).toEqual([...round, 'reachLevel8']);
    expect(ids.slice(5, 9)).toEqual(round);
    expect(ids.slice(9, 14)).toEqual([...round, 'reachLevel9']);
    expect(ids.slice(14, 18)).toEqual(round);
    expect(ids.slice(18, 23)).toEqual([...round, 'reachLevel10']);
    expect(ids.slice(23, 31)).toEqual([...round, ...round]);
    const state = createNewGame(grid, STATIONS);
    expect(rotatingGoal(4, 7).done?.(state)).toBe(false);
    state.earned = BUSINESS_LEVELS[7]!;
    expect(rotatingGoal(4, 7).done?.(state)).toBe(true);
  });

  it('pay by business level and target, not more every round without limit', () => {
    const early = rotatingGoal(23, 10);
    const late = rotatingGoal(23 + 4 * 20, 10);
    expect(late.id).toBe(early.id);
    // The pay per item of target stays the same however many rounds go by.
    expect(late.reward / late.target).toBeCloseTo(early.reward / early.target, 0);
    expect(rotatingGoal(23, 10).reward).toBeGreaterThan(rotatingGoal(23, 7).reward);
  });

  it('keep an existing save on the same objective when the chain grows', () => {
    const at = (index: number, progress = 0) => (migrate({ objectives: { index, progress } }, 14, MIGRATIONS, SAVE_VERSION) as { objectives: { index: number; progress: number } }).objectives;
    const id = (index: number) => (OBJECTIVES[index] ?? rotatingGoal(index - OBJECTIVES.length, 8)).id;
    expect(id(at(16).index)).toBe('secondLine');
    expect(id(at(17).index)).toBe('hireSecond');
    expect(id(at(18).index)).toBe('unlockTitanium');
    expect(id(at(22).index)).toBe('unlockPlatinum');
    // Old rotation: 4 goals a round. Round 1's shredding goal, half done.
    expect(at(23 + 5, 60)).toEqual({ index: OBJECTIVES.length + 6, progress: 60 });
    expect(id(OBJECTIVES.length + 6)).toBe('goalShred');
    expect(rotatingGoal(6, 8).target).toBe(rotatingGoal(1, 8).target * 1.5);
    // Round 3, after two level goals; and past the level rounds.
    expect(at(23 + 4 * 3).index).toBe(OBJECTIVES.length + 14);
    expect(id(at(23 + 4 * 5 + 2).index)).toBe('goalProducts');
    expect(at(23 + 4 * 5 + 2).index).toBe(OBJECTIVES.length + 23 + 2);
  });

  it('keep a save on its objective when the factory line tutorial is added', () => {
    const at = (index: number, progress = 0) => (migrate({ objectives: { index, progress } }, 15, MIGRATIONS, 16) as { objectives: { index: number; progress: number } }).objectives;
    const id = (index: number) => (OBJECTIVES[index] ?? rotatingGoal(index - OBJECTIVES.length, 8)).id;
    expect(id(at(11).index)).toBe('buildLine');
    expect(at(12, 3)).toEqual({ index: 12, progress: 3 });
    expect(id(12)).toBe('storeMetal');
    // Making products: starts the tutorial at picking them up.
    expect(id(at(13, 7).index)).toBe('collectProducts');
    expect(at(13, 7).progress).toBe(0);
    expect(id(at(14).index)).toBe('fillOrder');
    expect(id(at(15).index)).toBe('unlockCopper');
    expect(id(at(23).index)).toBe('unlockPlatinum');
    expect(at(24 + 5, 60)).toEqual({ index: OBJECTIVES.length + 5, progress: 60 });
  });
});
