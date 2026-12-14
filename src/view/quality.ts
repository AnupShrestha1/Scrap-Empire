// Steps the picture down (resolution, then shadow detail, and last shadows altogether) when frames come too slowly for a few seconds,
// so a weak GPU or a big full-screen canvas still plays smoothly. It only steps down, never back up, so it
// can't flicker between levels; a reload starts over at the top.

/** A level's limits: the highest devicePixelRatio drawn, the sun's shadow map size, and whether it casts at all. */
export interface QualityLevel {
  maxDpr: number;
  shadowMap: number;
  /** False on the last step, for the weakest phones and Chromebooks: no shadow pass at all. */
  shadows: boolean;
}

export function qualityLevels(mobile: boolean): QualityLevel[] {
  return mobile
    ? [
        { maxDpr: 1.5, shadowMap: 1024, shadows: true },
        { maxDpr: 1.25, shadowMap: 1024, shadows: true },
        { maxDpr: 1, shadowMap: 1024, shadows: true },
        { maxDpr: 0.8, shadowMap: 512, shadows: true },
        { maxDpr: 0.8, shadowMap: 512, shadows: false },
      ]
    : [
        { maxDpr: 1.5, shadowMap: 2048, shadows: true },
        { maxDpr: 1.25, shadowMap: 1024, shadows: true },
        // Never below 1 on a computer: a browser saving battery runs at 30 fps however light the game is.
        { maxDpr: 1, shadowMap: 1024, shadows: true },
        { maxDpr: 1, shadowMap: 1024, shadows: false },
      ];
}

const BUDGET = {
  /** Frames slower than this on average (about 40 fps) count as slow. */
  slowMs: 25,
  /** For this long in a row before stepping down. */
  holdS: 3,
  /** Nothing is judged this soon after starting or stepping down (loading, shader warm-up). */
  settleS: 3,
  /** A gap longer than this is a hitch or a hidden tab, not steady load: it's ignored. */
  gapMs: 120,
} as const;

export class FrameBudget {
  level = 0;
  private average = 16.7;
  private slowFor = 0;
  private settle: number = BUDGET.settleS;

  constructor(private readonly levels: number) {}

  /** Feeds one frame's duration; true when it's time to step down a level. */
  sample(elapsedMs: number): boolean {
    if (elapsedMs > BUDGET.gapMs || elapsedMs <= 0) return false;
    const s = elapsedMs / 1000;
    if (this.settle > 0) {
      this.settle -= s;
      return false;
    }
    this.average += (elapsedMs - this.average) * 0.05;
    this.slowFor = this.average > BUDGET.slowMs ? this.slowFor + s : 0;
    if (this.slowFor < BUDGET.holdS || this.level >= this.levels - 1) return false;
    this.level++;
    this.slowFor = 0;
    this.average = 16.7;
    this.settle = BUDGET.settleS;
    return true;
  }
}
