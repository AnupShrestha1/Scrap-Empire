// The player's look, chosen in the Customize editor (src/ui/profile.ts): a colour for each part of the
// character, a hat and its colour, and glasses.

export const HATS = ['none', 'hardhat', 'cap', 'beanie', 'tophat', 'cowboy', 'crown', 'propeller', 'party', 'laurel'] as const;
export type HatId = (typeof HATS)[number];

export const GLASSES = ['none', 'round', 'shades', 'goggles', 'monocle'] as const;
export type GlassesId = (typeof GLASSES)[number];

export interface Look {
  shirt: number;
  pants: number;
  shoes: number;
  skin: number;
  hair: number;
  hat: HatId;
  hatColor: number;
  glasses: GlassesId;
}

/** The parts recoloured on the character's own model. */
export type LookPart = 'shirt' | 'pants' | 'shoes' | 'skin' | 'hair';

export const LOOK_PARTS: readonly LookPart[] = ['shirt', 'pants', 'shoes', 'skin', 'hair'];

/** The colours on offer for each part; the first is the character's own. */
export const LOOK_OPTIONS: Readonly<Record<LookPart, readonly number[]>> = {
  shirt: [0x2c9671, 0xe94a4a, 0xff9f1c, 0xffc93c, 0x4aa8e0, 0x7b5cc8, 0xff6fb0, 0x3b3e4a, 0xf3f3f3, 0xd9a21b],
  pants: [0x5b66c4, 0x3b3e4a, 0x8a6a48, 0x6b7a3a, 0xc9ced8, 0xb0413e, 0x2f4a7a, 0xff9f1c],
  shoes: [0xffb84a, 0x3b3e4a, 0xf3f3f3, 0xe94a4a, 0x4aa8e0, 0x7a4a2a, 0x3ccf5a],
  skin: [0x9c5a3c, 0xf1c7a3, 0xe0a57a, 0xc68458, 0x7a4630, 0x4f2e21, 0xffe0c2],
  hair: [0x3b3b41, 0x1d1d22, 0x7a4a2a, 0xd9a35a, 0xe94a4a, 0x4aa8e0, 0xf3f3f3, 0xff6fb0],
};

/** Hat colours: the first is safety yellow, as a hard hat should be. */
export const HAT_COLORS: readonly number[] = [
  0xffc21a, 0xff7a1a, 0xe94a4a, 0xff6fb0, 0x8a5cff, 0x2f8cff, 0x1fc8b4, 0x3ccf5a, 0xf3f3f3, 0x6b6b7a, 0x1d2238, 0xd9a21b,
];

/** The character as it comes: the first option for each part, no hat and no glasses. */
export const DEFAULT_LOOK: Look = {
  shirt: LOOK_OPTIONS.shirt[0]!,
  pants: LOOK_OPTIONS.pants[0]!,
  shoes: LOOK_OPTIONS.shoes[0]!,
  skin: LOOK_OPTIONS.skin[0]!,
  hair: LOOK_OPTIONS.hair[0]!,
  hat: 'none',
  hatColor: HAT_COLORS[0]!,
  glasses: 'none',
};

/** Gold: the shirt and hat colour earned with contracts. */
export const GOLD = 0xd9a21b;

/** A look option earned by filling big contracts (data/endgame.ts CONTRACTS.rewardsAt), in order. */
export type LookReward = { part: 'hatColor' | 'shirt'; value: number } | { part: 'glasses'; value: GlassesId } | { part: 'hat'; value: HatId };

export const LOOK_REWARDS: readonly LookReward[] = [
  { part: 'hatColor', value: GOLD },
  { part: 'shirt', value: GOLD },
  { part: 'glasses', value: 'monocle' },
  { part: 'hat', value: 'laurel' },
];

/** Contracts needed for a look option, or 0 if it's free. */
export function lookRewardNeeds(part: LookReward['part'], value: number | string, rewardsAt: readonly number[]): number {
  const i = LOOK_REWARDS.findIndex((r) => r.part === part && r.value === value);
  return i < 0 ? 0 : (rewardsAt[i] ?? 0);
}

const isColor = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff;

/**
 * A saved look, made whole: the colours must all be there (or it's not a look at all), and a hat, its colour
 * and glasses are added where an older save has none.
 */
export function toLook(value: unknown): Look | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (!LOOK_PARTS.every((p) => isColor(v[p]))) return null;
  return {
    shirt: v.shirt as number,
    pants: v.pants as number,
    shoes: v.shoes as number,
    skin: v.skin as number,
    hair: v.hair as number,
    hat: HATS.includes(v.hat as HatId) ? (v.hat as HatId) : DEFAULT_LOOK.hat,
    hatColor: isColor(v.hatColor) ? v.hatColor : DEFAULT_LOOK.hatColor,
    glasses: GLASSES.includes(v.glasses as GlassesId) ? (v.glasses as GlassesId) : DEFAULT_LOOK.glasses,
  };
}

export const NAME_MAX = 16;

/** Letters, digits, spaces, _ and -, trimmed and cut to length. */
export function cleanName(raw: string): string {
  return raw
    .replace(/[^\p{L}\p{N} _'-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}
