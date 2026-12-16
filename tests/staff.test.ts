import { describe, expect, it } from 'vitest';
import { BUSINESS_LEVELS, ORDERS, STAFF } from '../src/data/balance';
import { STAFF_HOMES, STATIONS, YARD } from '../src/data/layout';
import { PURCHASE, UPGRADE_EFFECTS, UPGRADES } from '../src/data/upgrades';
import { PLAYER } from '../src/data/player';
import { hopperCapacity, processorCycleTicks, staffCapacity, staffSpeed, trayCapacity } from '../src/sim/effective';
import { memoryStorage } from '../src/platform/memoryStorage';
import { SAVE_KEYS, SaveManager } from '../src/save/saveManager';
import { parseGrid } from '../src/sim/grid';
import { findPath, walkable } from '../src/sim/path';
import { Simulation } from '../src/sim/simulation';
import { createNewGame, isGameState, sanitizeState, secondsToTicks, type GameState } from '../src/sim/state';
import type { SimEvent } from '../src/sim/events';
import type { ProcessorDef, StaffHutDef } from '../src/sim/stations';
import { newInteractionState, stepInteraction } from '../src/sim/systems/interaction';
import { staffAreas, staffHome } from '../src/sim/systems/staff';

const grid = parseGrid(YARD, STATIONS);
const hut = STATIONS.find((s): s is StaffHutDef => s.kind === 'staffHut')!;

/** A simulation with the player parked out of every zone, so only employees act. */
function simWith(state: GameState): Simulation {
  state.player.x = grid.playerStart.x;
  state.player.y = grid.playerStart.y;
  return new Simulation(state, grid, STATIONS, 'dump');
}

function run(sim: Simulation, seconds: number) {
  for (let i = 0; i < seconds * 4; i++) sim.advance(250);
}

function addEmployee(state: GameState, x: number, y: number) {
  state.employees.push({ id: state.employees.length, x, y, facing: 'down', stack: [] });
}

describe('pathfinding', () => {
  it('walks around walls instead of through them', () => {
    const g = parseGrid(['.....', '.~~~.', 'P....']);
    const path = findPath(g, { x: 2.5, y: 0.5 }, { x: 2.5, y: 2.5 })!;
    expect(path).toBeDefined();
    for (const p of path) expect(walkable(g, Math.floor(p.x), Math.floor(p.y))).toBe(true);
    expect(path.length).toBeGreaterThan(2);
  });

  it('does not cut corners between two blocked tiles', () => {
    const g = parseGrid(['.~', '~.', 'P.']);
    expect(findPath(g, { x: 0.5, y: 0.5 }, { x: 1.5, y: 1.5 })).toBeUndefined();
  });

  it('gives up on unreachable goals', () => {
    expect(findPath(grid, grid.playerStart, { x: 21.5, y: 11.5 })).toBeUndefined(); // inside the shredder
  });
});

describe('hiring', () => {
  function standOnHire(state: GameState, ticks: number) {
    const inter = newInteractionState();
    state.player.x = hut.zones.hire.x + 0.5;
    state.player.y = hut.zones.hire.y + 0.5;
    for (let i = 0; i < ticks; i++) stepInteraction(state, STATIONS, inter, []);
  }

  it('opens at business level 2, and gives the first employee free after the stand-still', () => {
    const state = createNewGame(grid, STATIONS);
    standOnHire(state, secondsToTicks(5));
    expect(state.employees).toHaveLength(0);
    state.earned = BUSINESS_LEVELS[STAFF.requiresLevel - 1]!;
    standOnHire(state, secondsToTicks(PURCHASE.delayS) - 1);
    expect(state.employees).toHaveLength(0);
    standOnHire(state, secondsToTicks(PURCHASE.delayS) + 2);
    expect(state.employees).toHaveLength(1);
    expect(state.money).toBe(0);
  });

  it('costs more for each later hire, takes nothing until affordable and stops at the cap', () => {
    const state = createNewGame(grid, STATIONS);
    state.earned = BUSINESS_LEVELS[STAFF.requiresLevel - 1]!;
    state.employees.push({ id: 0, x: 10.5, y: 12.5, facing: 'down', stack: [] });
    state.money = 100;
    standOnHire(state, secondsToTicks(6));
    expect(state.employees).toHaveLength(1);
    expect(state.hirePaid).toBe(0);
    expect(state.money).toBe(100);

    state.money = 100_000;
    // At level 2 only the free hire is open: the second waits for its business level.
    standOnHire(state, secondsToTicks(6));
    expect(state.employees).toHaveLength(1);
    expect(state.money).toBe(100_000);

    state.earned = BUSINESS_LEVELS[BUSINESS_LEVELS.length - 1]!;
    standOnHire(state, secondsToTicks(60));
    expect(state.employees).toHaveLength(STAFF.costs.length);
    const total = STAFF.costs.reduce((a, b) => a + b, 0);
    expect(state.money).toBe(100_000 - total);
  });

  it('waits for the stand-still like every pad that spends', () => {
    const state = createNewGame(grid, STATIONS);
    state.earned = BUSINESS_LEVELS[STAFF.requiresLevel - 1]!;
    state.money = 1000;
    standOnHire(state, secondsToTicks(PURCHASE.delayS) - 1);
    expect(state.money).toBe(1000);
  });
});

describe('employees', () => {
  it('collect scrap from the dump site and feed the shredder on their own', () => {
    const state = createNewGame(grid, STATIONS);
    addEmployee(state, 10.5, 12.5);
    const sim = simWith(state);
    run(sim, 40);
    const shredder = state.processors.shredder!;
    // Fed: scrap in the hopper, being shredded, or already shredded (its metal may be in the bins by now).
    const fed = shredder.hopper + (shredder.progress > 0 ? 1 : 0) + shredder.shredded;
    expect(fed).toBeGreaterThan(0);
  });

  it('clear the shredder tray into the bins', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600); // no deliveries, so nothing new gets shredded
    state.processors.shredder!.tray.iron = 5;
    state.processors.shredder!.tray.aluminium = 2;
    addEmployee(state, 24.5, 14.5);
    run(simWith(state), 30);
    expect(state.bins['bin-iron']!.count).toBe(5);
    expect(state.bins['bin-aluminium']!.count).toBe(2);
  });

  it('load a waiting truck from the factory line, and the order pays', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    Object.assign(state.lines['line-1']!, { built: true, out: 6, outItem: 'sheet' });
    Object.assign(state.bays['bay-a']!, { phase: 'waiting', timer: secondsToTicks(200), item: 'sheet', want: 4, have: 0 });
    addEmployee(state, 38.5, 16.5);
    run(simWith(state), 30);
    expect(state.money).toBeGreaterThan(0);
    expect(state.lines['line-1']!.out).toBeLessThanOrEqual(2);
  });

  it('never chase the same piece', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [{ id: 1, x: 10.5, y: 10.5, kind: 0 }];
    addEmployee(state, 8.5, 12.5);
    addEmployee(state, 12.5, 12.5);
    const sim = simWith(state);
    sim.advance(50);
    const targets = [...sim.brains.values()].map((b) => b.target).filter((t) => t?.kind === 'piece');
    expect(targets).toHaveLength(1);
  });

  it('never spend money', () => {
    const state = createNewGame(grid, STATIONS);
    state.money = 5000;
    for (let i = 0; i < 4; i++) addEmployee(state, 10.5 + i, 12.5);
    run(simWith(state), 60);
    expect(state.money).toBeGreaterThanOrEqual(5000);
    expect(state.upgrades.carry).toBe(0);
    expect(state.employees).toHaveLength(4);
  });

  it('keep the shredder going when the iron bin is full, by selling the overflow at the Scrap Dealer', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600);
    state.bins['bin-iron']!.count = 30;
    const shredder = state.processors.shredder!;
    shredder.tray.iron = 11;
    shredder.hopper = 6;
    state.upgrades.staffCarry = 3;
    addEmployee(state, 24.5, 14.5);
    const sold: SimEvent[] = [];
    const drained: SimEvent[] = [];
    const sim = simWith(state);
    for (let i = 0; i < 4 * 60; i++) {
      sim.advance(250);
      sold.push(...sim.drainEvents(drained).filter((e) => e.type === 'sold'));
    }
    expect(shredder.hopper).toBe(0);
    expect(shredder.progress).toBe(0);
    expect(sold.length).toBeGreaterThan(0);
    expect(sold.every((e) => e.type === 'sold' && e.station === 'dealer')).toBe(true);
    expect(state.money).toBeGreaterThan(0);
    expect(state.bins['bin-iron']!.count).toBe(30);
  });

  it('unjam a backed-up shredder even with their hands full of scrap', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600);
    state.bins['bin-iron']!.count = 30;
    const shredder = state.processors.shredder!;
    const def = STATIONS.find((st) => st.id === 'shredder')!;
    shredder.hopper = hopperCapacity(def as ProcessorDef, state);
    shredder.tray.iron = trayCapacity(def as ProcessorDef, state);
    addEmployee(state, 24.5, 14.5);
    const e = state.employees[0]!;
    while (e.stack.length < staffCapacity(state)) e.stack.push('scrap');
    const sold: SimEvent[] = [];
    const drained: SimEvent[] = [];
    const sim = simWith(state);
    for (let i = 0; i < 4 * 90; i++) {
      sim.advance(250);
      sold.push(...sim.drainEvents(drained).filter((ev) => ev.type === 'sold'));
    }
    expect(sold.length).toBeGreaterThan(0);
    // The shredder ran again, and the scrap in hand went into it.
    expect(e.stack.filter((i) => i === 'scrap').length).toBeLessThan(staffCapacity(state));
  });

  it('unjam a stopped shredder when the iron bin is full and a line is waiting for copper', () => {
    // With gold unlocked and the tray one short of full, a finished piece has no room for its iron and a
    // rare find, so the shredder stops; the iron bin is full, and a line is waiting for copper.
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600);
    state.earned = BUSINESS_LEVELS[5]!;
    state.upgrades.extraction = 5;
    state.lines['line-1']!.built = true;
    state.lines['line-1']!.product = 'motor';
    state.bins['bin-iron']!.count = 30;
    const shredder = state.processors.shredder!;
    const def = STATIONS.find((st) => st.id === 'shredder') as ProcessorDef;
    shredder.hopper = hopperCapacity(def, state);
    shredder.tray.iron = trayCapacity(def, state) - 1;
    addEmployee(state, 24.5, 14.5);
    const processed: SimEvent[] = [];
    const drained: SimEvent[] = [];
    const sim = simWith(state);
    for (let i = 0; i < 4 * 120; i++) {
      sim.advance(250);
      processed.push(...sim.drainEvents(drained).filter((ev) => ev.type === 'processed' && ev.station === 'shredder'));
    }
    expect(processed.length).toBeGreaterThan(5);
  });

  it('clear a line stuck on old products by selling them at the stall', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600);
    state.earned = 1e9;
    Object.assign(state.lines['line-1']!, { built: true, product: 'can', out: 3, outItem: 'sheet' });
    state.monument.stage = 5; // the statue is done, so it wants no sheets
    addEmployee(state, 38.5, 17.5);
    run(simWith(state), 40);
    expect(state.lines['line-1']!.out).toBe(0);
    expect(state.money).toBeGreaterThan(0);
  });
});

describe('save v9 → v10', () => {
  it('adds an empty staff', () => {
    const store = memoryStorage();
    const v9 = structuredClone(createNewGame(grid, STATIONS)) as unknown as Record<string, any>;
    delete v9.employees;
    delete v9.hirePaid;
    store.setItem(SAVE_KEYS.main, JSON.stringify({ v: 9, savedAt: 0, state: v9 }));
    const loaded = new SaveManager(store, isGameState).load();
    expect(loaded).not.toBeNull();
    const state = sanitizeState(loaded!.state, grid, STATIONS);
    expect(state.employees).toEqual([]);
    expect(state.hirePaid).toBe(0);
  });
});

describe('staff upgrades', () => {
  it('start employees slower than the player with small hands, and grow both per level', () => {
    const state = createNewGame(grid, STATIONS);
    expect(staffSpeed(state)).toBeLessThan(PLAYER.speed / 2 + 0.01);
    expect(staffCapacity(state)).toBe(STAFF.capacity);
    state.upgrades.staffSpeed = UPGRADES.staffSpeed.maxLevel;
    state.upgrades.staffCarry = UPGRADES.staffCarry.maxLevel;
    expect(staffSpeed(state)).toBeCloseTo(STAFF.speed + UPGRADE_EFFECTS.staffSpeedPerLevel * UPGRADES.staffSpeed.maxLevel);
    expect(staffCapacity(state)).toBe(STAFF.capacity + UPGRADES.staffCarry.maxLevel);
  });

  it('let an employee carry more per trip once upgraded', () => {
    const run = (carry: number) => {
      const state = createNewGame(grid, STATIONS);
      state.upgrades.staffCarry = carry;
      state.field.pieces = [];
      state.truck.timer = secondsToTicks(600);
      state.processors.shredder!.tray.iron = 8;
      addEmployee(state, 24.5, 14.5);
      const sim = simWith(state);
      let most = 0;
      for (let i = 0; i < 80; i++) {
        sim.advance(250);
        most = Math.max(most, state.employees[0]!.stack.length);
      }
      return most;
    };
    expect(run(0)).toBe(STAFF.capacity);
    expect(run(3)).toBe(STAFF.capacity + 3);
  });
});

describe('save v11 → v12', () => {
  it('adds the staff upgrades at level 0', () => {
    const store = memoryStorage();
    const v11 = structuredClone(createNewGame(grid, STATIONS)) as unknown as Record<string, any>;
    for (const key of ['upgrades', 'upgradePaid']) {
      delete v11[key].staffSpeed;
      delete v11[key].staffCarry;
    }
    v11.upgrades.carry = 2;
    store.setItem(SAVE_KEYS.main, JSON.stringify({ v: 11, savedAt: 0, state: v11 }));
    const loaded = new SaveManager(store, isGameState).load();
    expect(loaded).not.toBeNull();
    const state = sanitizeState(loaded!.state, grid, STATIONS);
    expect(state.upgrades).toMatchObject({ carry: 2, staffSpeed: 0, staffCarry: 0 });
  });
});

describe('staff areas', () => {
  const team = (n: number) => {
    const state = createNewGame(grid, STATIONS);
    for (let i = 0; i < n; i++) addEmployee(state, 10.5, 12.5);
    return state.employees.map((e) => staffAreas(state, e));
  };

  it('a lone employee does everything', () => {
    expect(team(1)).toEqual([['scrap', 'storage', 'factory']]);
  });

  it('two split the shredders from the factory', () => {
    expect(team(2)).toEqual([['scrap', 'storage'], ['factory']]);
  });

  it('three: one on scrap and storage, two on the factory lines', () => {
    expect(team(3)).toEqual([['scrap', 'storage'], ['factory'], ['factory']]);
  });

  it('four or more each keep to one area, every area covered, at least two on the factory', () => {
    for (const n of [4, 5, 6, 7, 8]) {
      const areas = team(n);
      expect(areas.every((a) => a.length === 1)).toBe(true);
      expect(new Set(areas.flat())).toEqual(new Set(['scrap', 'storage', 'factory']));
      expect(areas.filter((a) => a[0] === 'factory').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('walk back to a spot in their own area when there is nothing to do, apart from each other', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600);
    state.earned = BUSINESS_LEVELS[5]!;
    state.lines['line-1']!.built = true;
    // Four employees (scrap, storage, factory, factory), all finishing a job at the factory.
    for (let i = 0; i < 4; i++) addEmployee(state, 38.5, 17.5);
    run(simWith(state), 40);
    const [scrap, storage, factory, factory2] = state.employees;
    const near = (e: { x: number; y: number }, p: { x: number; y: number }, d: number) => Math.hypot(e.x - p.x, e.y - p.y) < d;
    expect(near(scrap!, STAFF_HOMES.scrap[0], 0.1)).toBe(true);
    expect(near(storage!, STAFF_HOMES.storage[0], 0.1)).toBe(true);
    expect(near(factory!, STAFF_HOMES.factory[0], 0.1)).toBe(true);
    expect(near(factory2!, STAFF_HOMES.factory[1], 0.1)).toBe(true);
    for (const e of state.employees) expect(near(e, staffHome(state, e, grid)!, 0.1)).toBe(true);
  });

  it('wait on open ground, off every pad', () => {
    const pads = STATIONS.filter((st) => st.kind === 'cashPad' || st.kind === 'staffHut').flatMap((st) => Object.values(st.zones));
    for (const spot of Object.values(STAFF_HOMES).flat()) {
      expect(walkable(grid, Math.floor(spot.x), Math.floor(spot.y))).toBe(true);
      const onPad = pads.some((r) => spot.x >= r.x && spot.x < r.x + r.w && spot.y >= r.y && spot.y < r.y + r.h);
      expect(onPad).toBe(false);
    }
  });

  it('one employee alone, covering everything, waits where the last job ended', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600);
    addEmployee(state, 38.5, 17.5);
    expect(staffHome(state, state.employees[0]!, grid)).toBeUndefined();
    run(simWith(state), 10);
    expect(state.employees[0]).toMatchObject({ x: 38.5, y: 17.5 });
  });

  it('collect scrap last: with scrap in hand and the tray filling up, feed the shredder before picking up more', () => {
    const state = createNewGame(grid, STATIONS);
    state.truck.timer = secondsToTicks(600);
    const shredder = STATIONS.find((s): s is ProcessorDef => s.id === 'shredder')!;
    const machine = state.processors.shredder!;
    machine.tray.iron = trayCapacity(shredder, state) - 1;
    // One employee (does everything), by the dump with one scrap in hand and more lying around.
    addEmployee(state, 15.5, 12.5);
    state.employees[0]!.stack = ['scrap'];
    const sim = simWith(state);
    const order: string[] = [];
    for (let i = 0; i < 4 * 20 && order.length < 2; i++) {
      sim.advance(250);
      for (const ev of sim.drainEvents([])) {
        if (ev.type !== 'itemMoved' || !ev.from.startsWith('staff-') && ev.from !== 'dump') continue;
        if (ev.from === 'dump') order.push('pickup');
        else if (ev.to === 'shredder') order.push('hopper');
      }
    }
    expect(order[0]).toBe('hopper');
  });

  /** Runs until `seen` matches an itemMoved event, or `seconds` pass; whether it did. */
  const moves = (sim: Simulation, seconds: number, seen: (ev: Extract<SimEvent, { type: 'itemMoved' }>) => boolean) => {
    for (let i = 0; i < seconds * 4; i++) {
      sim.advance(250);
      if (sim.drainEvents([]).some((ev) => ev.type === 'itemMoved' && seen(ev))) return true;
    }
    return false;
  };

  it('a factory hand runs to a stopped shredder when no free colleague is nearer', () => {
    const state = createNewGame(grid, STATIONS);
    state.truck.timer = secondsToTicks(600);
    state.lines['line-1']!.built = true;
    const shredder = STATIONS.find((s): s is ProcessorDef => s.id === 'shredder')!;
    const machine = state.processors.shredder!;
    machine.tray.iron = trayCapacity(shredder, state);
    machine.progress = processorCycleTicks(shredder, state, machine);
    addEmployee(state, 10.5, 12.5); // scrap and storage: busy carrying metal
    addEmployee(state, 38.5, 16.5); // factory, nothing to do there
    state.employees[0]!.stack = ['copper', 'copper'];
    expect(moves(simWith(state), 30, (ev) => ev.from === 'shredder' && ev.to === 'staff-1')).toBe(true);
  });

  it('a shredder hand loads a truck that is about to leave when the factory hands are busy', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600);
    Object.assign(state.lines['line-1']!, { built: true, out: 6, outItem: 'sheet' });
    Object.assign(state.bays['bay-a']!, { phase: 'waiting', timer: secondsToTicks(ORDERS.patienceS * 0.25), item: 'sheet', want: 3, have: 0 });
    addEmployee(state, 36.5, 16.5); // scrap and storage, near the factory
    addEmployee(state, 10.5, 12.5); // factory, far off and carrying metal
    state.employees[1]!.stack = ['copper', 'copper'];
    expect(moves(simWith(state), 30, (ev) => ev.from === 'staff-0' && ev.to === 'bay-a')).toBe(true);
  });

  it('leave a truck with plenty of patience to the factory hands', () => {
    const state = createNewGame(grid, STATIONS);
    state.field.pieces = [];
    state.truck.timer = secondsToTicks(600);
    state.processors.shredder!.tray.iron = 3;
    Object.assign(state.lines['line-1']!, { built: true, out: 6, outItem: 'sheet' });
    Object.assign(state.bays['bay-a']!, { phase: 'waiting', timer: secondsToTicks(ORDERS.patienceS), item: 'sheet', want: 3, have: 0 });
    addEmployee(state, 36.5, 16.5);
    addEmployee(state, 10.5, 12.5);
    state.employees[1]!.stack = ['copper', 'copper'];
    // The shredder hand sees to their own tray first rather than the truck.
    expect(moves(simWith(state), 30, (ev) => ev.from === 'shredder' && ev.to === 'staff-0')).toBe(true);
  });

  it('with nothing to do in their own area, help out where the yard is behind', () => {
    const state = createNewGame(grid, STATIONS);
    state.truck.timer = secondsToTicks(600);
    state.lines['line-1']!.built = true;
    addEmployee(state, 10.5, 12.5);
    addEmployee(state, 38.5, 16.5); // factory, no trucks: helps feed the shredder
    expect(moves(simWith(state), 40, (ev) => ev.from === 'dump' && ev.to === 'staff-1')).toBe(true);
  });

  it('a team of three keeps the shredder going before any line is built', () => {
    const state = createNewGame(grid, STATIONS);
    state.earned = BUSINESS_LEVELS[2]!;
    for (let i = 0; i < 3; i++) addEmployee(state, 10.5, 12.5);
    const sim = simWith(state);
    const shredded: SimEvent[] = [];
    for (let i = 0; i < 4 * 20; i++) {
      sim.advance(250);
      shredded.push(...sim.drainEvents([]).filter((ev) => ev.type === 'processed' && ev.station === 'shredder'));
    }
    expect(shredded.length).toBeGreaterThan(0);
  });
});
