import { describe, expect, it } from 'vitest';
import { FrameBudget, qualityLevels } from '../src/view/quality';

const feed = (budget: FrameBudget, ms: number, seconds: number) => {
  let stepped = 0;
  for (let t = 0; t < seconds * 1000; t += ms) if (budget.sample(ms)) stepped++;
  return stepped;
};

describe('adaptive quality', () => {
  it('stays put at 60 fps', () => {
    const budget = new FrameBudget(4);
    expect(feed(budget, 16.7, 60)).toBe(0);
    expect(budget.level).toBe(0);
  });

  it('steps down after a few seconds of slow frames, one level at a time, and stops at the lowest', () => {
    const budget = new FrameBudget(3);
    expect(feed(budget, 40, 5)).toBe(0);
    expect(feed(budget, 40, 3)).toBe(1);
    expect(feed(budget, 40, 60)).toBe(1);
    expect(budget.level).toBe(2);
  });

  it('ignores one-off hitches and hidden-tab gaps', () => {
    const budget = new FrameBudget(4);
    for (let i = 0; i < 200; i++) {
      budget.sample(16.7);
      if (i % 20 === 0) budget.sample(500);
    }
    expect(budget.level).toBe(0);
  });

  it('never draws a computer below 1x resolution', () => {
    expect(Math.min(...qualityLevels(false).map((l) => l.maxDpr))).toBe(1);
  });

  it('turns shadows off only on the last step', () => {
    for (const mobile of [true, false]) {
      const levels = qualityLevels(mobile);
      expect(levels.at(-1)!.shadows).toBe(false);
      expect(levels.slice(0, -1).every((l) => l.shadows)).toBe(true);
    }
  });
});
