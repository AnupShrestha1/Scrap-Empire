// Pacing targets, shared by the balance report (npm run balance) and the pacing unit test.

/** When each business level should arrive (minutes), from docs/PROGRESSION.md §8. */
export const LEVEL_TARGETS: Readonly<Record<number, readonly [number, number]>> = {
  2: [1.5, 2.5],
  3: [3, 5],
  4: [7, 10],
  5: [12, 16],
  6: [18, 24],
  7: [26, 34],
  8: [36, 46],
  9: [48, 58],
  10: [62, 74],
};

/** Longest wait between purchases allowed in each phase (seconds). */
export const GAP_TARGETS: readonly { from: number; to: number; longest: number }[] = [
  { from: 0, to: 10, longest: 90 },
  { from: 10, to: 30, longest: 150 },
  { from: 30, to: 50, longest: 240 },
  { from: 50, to: 75, longest: 300 },
];
