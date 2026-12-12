import { describe, expect, it } from 'vitest';
import { PROFILES, purchaseGaps, runBot } from '../tools/bot';
import { GAP_TARGETS, LEVEL_TARGETS } from '../tools/targets';

// The balance bot plays the whole game (75 simulated minutes, about a second): business levels and the waits
// between purchases must stay on target, so a balance change that breaks pacing fails here, not in play.
describe('pacing', () => {
  const efficient = runBot(75);

  it('reaches every business level in its target window', () => {
    for (const [level, [lo, hi]] of Object.entries(LEVEL_TARGETS)) {
      const at = efficient.stats.levelAt[Number(level)];
      expect(at, `level ${level} reached`).toBeDefined();
      expect(at! / 60, `level ${level} minute`).toBeGreaterThanOrEqual(lo);
      expect(at! / 60, `level ${level} minute`).toBeLessThanOrEqual(hi);
    }
  });

  it('never makes the player wait too long between purchases', () => {
    for (const g of GAP_TARGETS) {
      expect(purchaseGaps(efficient.timeline, g.to, g.from).longest, `longest gap ${g.from}–${g.to} min`).toBeLessThanOrEqual(g.longest);
    }
  });

  it('lets a casual player reach the top level too', () => {
    expect(runBot(75, 300, PROFILES.casual).stats.levelAt[10]).toBeDefined();
  });
});
