// `npm run stalls` (PROBE_CASUAL=1 for the casual bot): where the bot's game stalls, per 5 minutes:
// how often each machine, line and bin sits stuck (share of time).
import { test } from 'vitest';
import { runBot, PROFILES } from './bot';
import { binCapacity, hopperCapacity } from '../src/sim/effective';
import { fieldUnits } from '../src/sim/systems/field';
import { lineStatus, missingInput } from '../src/sim/systems/manufacturing';
import { processorStatus } from '../src/sim/systems/processing';
import { staffAreas } from '../src/sim/systems/staff';
import { FIELD } from '../src/data/balance';
import type { Simulation } from '../src/sim/simulation';
import type { FactoryDef, ProcessorDef } from '../src/sim/stations';

/** Private parts of the simulation the probe reads. */
interface Probed {
  processorDefs: readonly ProcessorDef[];
  factories: readonly FactoryDef[];
}

declare const process: { stdout: { write(text: string): void }; env: Record<string, string | undefined> };

test('probe', () => {
  const W = 300 * 20;
  const rows: Record<string, number>[] = [];
  let t = 0;
  const add = (k: string, v = 1) => {
    const w = Math.floor(t / W);
    while (rows.length <= w) rows.push({});
    rows[w]![k] = (rows[w]![k] ?? 0) + v;
  };
  const probe = (sim: Simulation) => {
    t++;
    if (t % 20) return; // once a second
    const s = sim.state;
    for (const def of (sim as unknown as Probed).processorDefs) {
      const m = s.processors[def.id]!;
      if (!m.built) continue;
      const st = processorStatus(def, m);
      add(`${def.id}:${st}`);
      if (m.hopper === 0 && st !== 'processing') add(`${def.id}:hopperEmpty`);
      if (m.hopper >= hopperCapacity(def, s)) add(`${def.id}:hopperFull`);
    }
    if (fieldUnits(s.field) >= FIELD.capacity) add('field:full');
    for (const f of (sim as unknown as Probed).factories) for (const l of f.lines) {
      const st = s.lines[l.id]!;
      if (!st.built) continue;
      const status = lineStatus(st, sim.binDefs, s.bins);
      add(`line:${status}`);
      if (status === 'starved') add(`short:${missingInput(st.product, sim.binDefs, s.bins)}`);
    }
    for (const b of sim.binDefs.values()) {
      const c = s.bins[b.id]!.count;
      if (c >= binCapacity(b, s)) add(`binFull:${b.item}`);
    }
    for (const e of s.employees) {
      const b = sim.brains.get(e.id);
      if (!b?.target) add(`idle:${staffAreas(s, e).join('+')}`);
    }
    add('seconds');
  };
  const profile = process.env.PROBE_CASUAL ? PROFILES.casual : PROFILES.efficient;
  runBot(75, 300, profile, probe);
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => k !== 'seconds').sort();
  const out = ['window  ' + keys.join(' | ')];
  rows.forEach((r, i) => {
    out.push(`${i * 5}-${i * 5 + 5}: ` + keys.filter((k) => r[k]).map((k) => `${k}=${r[k]}`).join(' '));
  });
  process.stdout.write(out.join('\n') + '\n');
}, 120000);
