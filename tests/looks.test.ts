import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, NAME_MAX, cleanName, toLook } from '../src/data/looks';

describe('character looks', () => {
  it('reads a look saved before hats and glasses, adding none of either', () => {
    const old = { shirt: 1, pants: 2, shoes: 3, skin: 4, hair: 5 };
    expect(toLook(old)).toEqual({ ...old, hat: 'none', hatColor: DEFAULT_LOOK.hatColor, glasses: 'none' });
  });

  it('keeps a full look as it is', () => {
    const look = { ...DEFAULT_LOOK, hat: 'crown' as const, hatColor: 0x123456, glasses: 'goggles' as const };
    expect(toLook(look)).toEqual(look);
  });

  it('turns away broken looks and unknown hats', () => {
    expect(toLook(null)).toBeNull();
    expect(toLook({ shirt: 'red' })).toBeNull();
    expect(toLook({ ...DEFAULT_LOOK, hat: 'sombrero' })?.hat ?? 'none').toBe('none');
  });

  it('cleans names: no markup, single spaces, at most NAME_MAX letters', () => {
    expect(cleanName('  <b>Anup</b>  ')).toBe('bAnupb');
    expect(cleanName('Mr   Scrap')).toBe('Mr Scrap');
    expect(cleanName('x'.repeat(40))).toHaveLength(NAME_MAX);
    expect(cleanName("O'Neil-Ramos")).toBe("O'Neil-Ramos");
  });
});
