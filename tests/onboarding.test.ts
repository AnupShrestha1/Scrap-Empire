import { describe, expect, it } from 'vitest';
import { STATIONS, YARD } from '../src/data/layout';
import { memoryStorage } from '../src/platform/memoryStorage';
import { SettingsStore } from '../src/settings';
import { parseGrid } from '../src/sim/grid';
import { Simulation } from '../src/sim/simulation';
import { createNewGame } from '../src/sim/state';
import { earnHint } from '../src/view/stations';

const grid = parseGrid(YARD, STATIONS);

function sim() {
  return new Simulation(createNewGame(grid, STATIONS), grid, STATIONS, 'dump');
}

describe('"earn more" goals point at the next step that earns', () => {
  it('empty-handed: collect scrap', () => {
    expect(earnHint(sim())).toEqual({ station: 'dump', zone: 'field' });
  });

  it('scrap in hand: the shredder; metal on its tray: take it off', () => {
    const s = sim();
    s.state.player.stack = ['scrap'];
    expect(earnHint(s)).toEqual({ station: 'shredder', zone: 'input' });
    s.state.player.stack = [];
    s.state.processors.shredder!.tray.iron = 2;
    expect(earnHint(s)).toEqual({ station: 'shredder', zone: 'output' });
  });

  it('metal in hand: the Scrap Dealer', () => {
    const s = sim();
    s.state.player.stack = ['iron'];
    expect(earnHint(s).zone).toBe('sell');
    expect(STATIONS.find((st) => st.id === earnHint(s).station)?.kind).toBe('dealer');
  });

  it('a waiting truck: the line making what it wants, or the truck when it is in hand', () => {
    const s = sim();
    Object.assign(s.state.lines['line-1']!, { built: true, out: 3, outItem: 'sheet' });
    Object.assign(s.state.bays['bay-a']!, { phase: 'waiting', timer: 100, item: 'sheet', want: 3, have: 0 });
    expect(earnHint(s)).toEqual({ station: 'factory', zone: 'line-1' });
    s.state.player.stack = ['sheet'];
    expect(earnHint(s)).toEqual({ station: 'bay-a', zone: 'load' });
  });
});

describe('the movement hint setting', () => {
  it('starts unset and is kept once set', () => {
    const storage = memoryStorage();
    const settings = new SettingsStore(storage);
    expect(settings.value.moved).toBe(false);
    settings.set({ moved: true });
    expect(new SettingsStore(storage).value.moved).toBe(true);
  });
});
