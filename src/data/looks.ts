// The player's look: a colour for each part of the character, chosen in the main menu's Customize card.

export interface Look {
  shirt: number;
  pants: number;
  shoes: number;
  skin: number;
  hair: number;
}

export type LookPart = keyof Look;

export const LOOK_PARTS: readonly LookPart[] = ['shirt', 'pants', 'shoes', 'skin', 'hair'];

/** The colours on offer for each part; the first is the character's own. */
export const LOOK_OPTIONS: Readonly<Record<LookPart, readonly number[]>> = {
  shirt: [0x2c9671, 0xe94a4a, 0xff9f1c, 0xffc93c, 0x4aa8e0, 0x7b5cc8, 0xff6fb0, 0x3b3e4a],
  pants: [0x5b66c4, 0x3b3e4a, 0x8a6a48, 0x6b7a3a, 0xc9ced8, 0xb0413e, 0x2f4a7a],
  shoes: [0xffb84a, 0x3b3e4a, 0xf3f3f3, 0xe94a4a, 0x4aa8e0, 0x7a4a2a],
  skin: [0x9c5a3c, 0xf1c7a3, 0xe0a57a, 0xc68458, 0x7a4630, 0x4f2e21],
  hair: [0x3b3b41, 0x1d1d22, 0x7a4a2a, 0xd9a35a, 0xe94a4a, 0x4aa8e0, 0xf3f3f3],
};

/** The character as it comes: the first option for each part. */
export const DEFAULT_LOOK: Look = {
  shirt: LOOK_OPTIONS.shirt[0]!,
  pants: LOOK_OPTIONS.pants[0]!,
  shoes: LOOK_OPTIONS.shoes[0]!,
  skin: LOOK_OPTIONS.skin[0]!,
  hair: LOOK_OPTIONS.hair[0]!,
};

export function isLook(value: unknown): value is Look {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return LOOK_PARTS.every((p) => typeof v[p] === 'number' && Number.isInteger(v[p]) && (v[p] as number) >= 0 && (v[p] as number) <= 0xffffff);
}
