import { describe, expect, it } from 'vitest';
import { STATIONS, YARD } from '../src/data/layout';
import { binCapacity, unstorableMetal } from '../src/sim/effective';
import { parseGrid } from '../src/sim/grid';
import { createNewGame } from '../src/sim/state';
import type { BinDef } from '../src/sim/stations';

const grid = parseGrid(YARD, STATIONS);
const ironBin = STATIONS.find((s): s is BinDef => s.kind === 'bin' && s.item === 'iron')!;

describe('carrying metal whose storage is full', () => {
  it('is nothing while the storage has room, or the player carries no metal', () => {
    const state = createNewGame(grid, STATIONS);
    state.player.stack = ['iron'];
    expect(unstorableMetal(state, STATIONS)).toBeNull();
    state.bins[ironBin.id]!.count = binCapacity(ironBin, state);
    state.player.stack = ['scrap'];
    expect(unstorableMetal(state, STATIONS)).toBeNull();
  });

  it('names the metal once its storage is full, so the arrow points at the Scrap Dealer', () => {
    const state = createNewGame(grid, STATIONS);
    state.bins[ironBin.id]!.count = binCapacity(ironBin, state);
    state.player.stack = ['scrap', 'iron'];
    expect(unstorableMetal(state, STATIONS)).toBe('iron');
  });
});
