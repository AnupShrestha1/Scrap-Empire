import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { cash, format, LANGUAGES, setLocale, t } from '../src/i18n';

describe('i18n', () => {
  it('looks up English strings', () => {
    expect(t('boot.error')).toBe(en['boot.error']);
  });

  it('fills placeholders and leaves unknown ones', () => {
    expect(format('{item} storage full ({n}/{max})', { item: 'Iron', n: 50 })).toBe('Iron storage full (50/{max})');
  });
});

describe('translations', () => {
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

  it.each(Object.entries(LANGUAGES))('%s has every key with the same placeholders', (_code, strings) => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(strings[key], key).toBeTruthy();
      expect(placeholders(strings[key]), key).toEqual(placeholders(en[key]));
    }
    expect(Object.keys(strings).sort()).toEqual(Object.keys(en).sort());
  });

  it('follows the locale and falls back to English', () => {
    setLocale('pt-BR');
    expect(t('menu.play')).toBe('JOGAR');
    expect(cash(12500)).toBe('12.500');
    setLocale('es-419');
    expect(t('menu.play')).toBe('JUGAR');
    setLocale('ja-JP');
    expect(t('menu.play')).toBe('PLAY');
    expect(cash(12500)).toBe('12,500');
    setLocale('en-US');
  });
});
