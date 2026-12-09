// The objective chain (docs/PROGRESSION.md §3). The first steps teach the loop within a minute; later ones
// point at each new unlock. Each objective counts matching sim events, or checks the state for things
// already done.
import { isMetal } from './items';
import type { SimEvent } from '../sim/events';
import type { GameState } from '../sim/state';
import { businessLevel } from './balance';

export interface ObjectiveDef {
  id: string;
  /** How many matching events complete it. */
  target: number;
  reward: number;
  /** How much an event counts towards the target (usually 0 or 1). */
  counts?: (e: SimEvent) => number;
  /** Already satisfied by the current state (e.g. an upgrade bought earlier). */
  done?: (s: GameState) => boolean;
  /** Where the hint arrow points: a station and one of its zones (for the factory, also a line's id: its output spot). */
  hint?: { station: string; zone: string };
}

const level = (n: number) => (s: GameState) => businessLevel(s.earned) >= n;
const extraction = (n: number) => (s: GameState) => s.upgrades.extraction >= n;

export const OBJECTIVES: readonly ObjectiveDef[] = [
  {
    id: 'pickScrap',
    target: 1,
    reward: 10,
    counts: (e) => +(e.type === 'itemMoved' && e.item === 'scrap' && e.from === 'dump' && e.to === 'player'),
    hint: { station: 'dump', zone: 'field' },
  },
  {
    id: 'feedShredder',
    target: 3,
    reward: 10,
    counts: (e) => +(e.type === 'itemMoved' && e.to === 'shredder' && e.from === 'player'),
    hint: { station: 'shredder', zone: 'input' },
  },
  {
    id: 'collectMetal',
    target: 1,
    reward: 10,
    counts: (e) => +(e.type === 'itemMoved' && e.from === 'shredder' && e.to === 'player'),
    hint: { station: 'shredder', zone: 'output' },
  },
  {
    id: 'sellIron',
    target: 3,
    reward: 20,
    counts: (e) => +(e.type === 'sold' && e.station === 'dealer'),
    hint: { station: 'dealer', zone: 'sell' },
  },
  { id: 'buyCarry', target: 1, reward: 20, done: (s) => s.upgrades.carry > 0, hint: { station: 'pad-carry', zone: 'buy' } },
  {
    id: 'shred20',
    target: 20,
    reward: 40,
    counts: (e) => +(e.type === 'processed' && e.station.startsWith('shredder')),
    hint: { station: 'shredder', zone: 'input' },
  },
  { id: 'buyMagnet', target: 1, reward: 40, done: (s) => s.upgrades.magnet > 0, hint: { station: 'pad-magnet', zone: 'buy' } },
  { id: 'reachLevel2', target: 1, reward: 80, done: level(2) },
  { id: 'hireFirst', target: 1, reward: 60, done: (s) => s.employees.length > 0, hint: { station: 'staff-hut', zone: 'hire' } },
  {
    id: 'secondUpgrade',
    target: 1,
    reward: 100,
    done: (s) => s.upgrades.shredderSpeed + s.upgrades.binSize + s.upgrades.supply > 0,
    hint: { station: 'pad-shredder', zone: 'buy' },
  },
  { id: 'reachLevel3', target: 1, reward: 150, done: level(3) },
  { id: 'buildLine', target: 1, reward: 200, done: (s) => s.lines['line-1']?.built === true, hint: { station: 'factory', zone: 'build' } },
  {
    id: 'storeMetal',
    target: 5,
    reward: 40,
    counts: (e) => +(e.type === 'itemMoved' && e.from === 'player' && e.to.startsWith('bin-') && isMetal(e.item)),
    hint: { station: 'bin-iron', zone: 'deposit' },
  },
  // The factory line tutorial: products come out on the line's output spot; the first truck comes for the
  // first product and wants three, so the three picked up fill it. Then the recipe pad and the stall.
  {
    id: 'collectProducts',
    target: 3,
    reward: 60,
    counts: (e) => +(e.type === 'itemMoved' && e.from.startsWith('line-') && e.to === 'player'),
    hint: { station: 'factory', zone: 'line-1' },
  },
  { id: 'fillOrder', target: 1, reward: 300, counts: (e) => +(e.type === 'orderFilled'), hint: { station: 'bay-a', zone: 'load' } },
  { id: 'chooseProduct', target: 1, reward: 50, counts: (e) => +(e.type === 'recipesOpen'), hint: { station: 'factory', zone: 'recipes' } },
  {
    id: 'sellProduct',
    target: 1,
    reward: 80,
    counts: (e) => +(e.type === 'sold' && e.station === 'outlet' && !e.staff),
    hint: { station: 'outlet', zone: 'sell' },
  },
  {
    id: 'makeProducts',
    target: 10,
    reward: 200,
    counts: (e) => +(e.type === 'processed' && e.station.startsWith('line-')),
    hint: { station: 'factory', zone: 'line-1' },
  },
  { id: 'unlockCopper', target: 1, reward: 400, done: extraction(1), hint: { station: 'pad-extraction', zone: 'buy' } },
  { id: 'secondLine', target: 1, reward: 600, done: (s) => s.lines['line-2']?.built === true, hint: { station: 'factory', zone: 'build' } },
  // The second hire opens at business level 4 (balance.ts STAFF.hireLevels), about when the second line is built.
  { id: 'hireSecond', target: 1, reward: 400, done: (s) => s.employees.length >= 2, hint: { station: 'staff-hut', zone: 'hire' } },
  { id: 'reachLevel5', target: 1, reward: 1000, done: level(5) },
  { id: 'unlockTitanium', target: 1, reward: 1500, done: extraction(3), hint: { station: 'pad-extraction', zone: 'buy' } },
  { id: 'reachLevel6', target: 1, reward: 2000, done: level(6) },
  { id: 'unlockGold', target: 1, reward: 2500, done: extraction(5), hint: { station: 'pad-extraction', zone: 'buy' } },
  { id: 'reachLevel7', target: 1, reward: 3500, done: level(7) },
  { id: 'unlockPlatinum', target: 1, reward: 5000, done: extraction(7), hint: { station: 'pad-extraction', zone: 'buy' } },
];

/** After the chain: goals that cycle through these, each round bigger and better paid. */
const GOALS: readonly { id: string; target: number; counts: (e: SimEvent) => number }[] = [
  { id: 'goalOrders', target: 4, counts: (e) => +(e.type === 'orderFilled') },
  { id: 'goalShred', target: 150, counts: (e) => +(e.type === 'processed' && e.station.startsWith('shredder')) },
  { id: 'goalProducts', target: 40, counts: (e) => +(e.type === 'processed' && e.station.startsWith('line-')) },
  { id: 'goalRare', target: 6, counts: (e) => +(e.type === 'found' && e.item !== 'aluminium' && e.item !== 'copper') },
];

/**
 * A goal's base reward at each business level (index = level; below the first listed, the first). The
 * reward grows with the goal's target, so pay per minute of effort stays about the same round after round;
 * it used to grow 1.4x a round without limit, until one goal paid more than everything left to buy.
 */
const GOAL_REWARDS: Readonly<Record<number, number>> = { 7: 2500, 8: 3000, 9: 3500, 10: 4000 };

/**
 * The level-ups past the chain, each closing a round of goals: reach level 8 after the first round, 9 after
 * the third and 10 after the fifth, about when a steady player gets there, so the goals keep coming between
 * level-ups rather than one "reach level" goal standing still for twenty minutes. Each pays the same as that
 * level's chest, like the chain's own level goals.
 */
const LEVEL_GOALS: readonly { level: number; reward: number; round: number }[] = [
  { level: 8, reward: 6000, round: 0 },
  { level: 9, reward: 10000, round: 2 },
  { level: 10, reward: 16000, round: 4 },
];

/** How many rotating goals there are up to and including the last level goal. */
const LEVEL_ROUNDS_LENGTH = (LEVEL_GOALS.at(-1)!.round + 1) * GOALS.length + LEVEL_GOALS.length;

/** The `n`th goal after the chain (0-based), at business level `businessLvl`. */
export function rotatingGoal(n: number, businessLvl: number): ObjectiveDef {
  let round = 0;
  let slot = n;
  if (n >= LEVEL_ROUNDS_LENGTH) {
    round = LEVEL_GOALS.at(-1)!.round + 1 + Math.floor((n - LEVEL_ROUNDS_LENGTH) / GOALS.length);
    slot = (n - LEVEL_ROUNDS_LENGTH) % GOALS.length;
  } else {
    // Walk the first rounds, some a goal longer.
    while (slot >= GOALS.length + Number(LEVEL_GOALS.some((g) => g.round === round))) {
      slot -= GOALS.length + Number(LEVEL_GOALS.some((g) => g.round === round));
      round++;
    }
  }
  const levelGoal = slot === GOALS.length ? LEVEL_GOALS.find((g) => g.round === round) : undefined;
  if (levelGoal) {
    return { id: `reachLevel${levelGoal.level}`, target: 1, reward: levelGoal.reward, done: level(levelGoal.level) };
  }
  const goal = GOALS[slot]!;
  const scale = 1 + round * 0.5;
  const levels = Object.keys(GOAL_REWARDS).map(Number);
  const base = GOAL_REWARDS[Math.min(Math.max(businessLvl, Math.min(...levels)), Math.max(...levels))]!;
  return {
    id: goal.id,
    target: Math.round(goal.target * scale),
    reward: Math.round((base * scale) / 100) * 100,
    counts: goal.counts,
  };
}
