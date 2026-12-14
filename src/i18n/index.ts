import type { ItemId } from '../data/items';
import type { UpgradeId } from '../data/upgrades';
import { en } from './en';
import { de } from './de';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pl } from './pl';
import { pt } from './pt';
import { ru } from './ru';
import { tr } from './tr';

export type StringKey = keyof typeof en;
export type StringParams = Readonly<Record<string, string | number>>;
/** A translation: every English key, in another language. */
export type Strings = Readonly<Record<StringKey, string>>;

/** The languages besides English, by their two-letter code. */
export const LANGUAGES: Readonly<Record<string, Strings>> = { de, es, fr, it, pl, pt, ru, tr };

let strings: Strings = en;
let language = 'en';
let numbers = new Intl.NumberFormat('en-US');

/**
 * Picks the UI language from a BCP 47 locale ("pt-BR", "es-419"): its language if there's a translation,
 * else English. Numbers follow the locale too ("12.500" in Spanish).
 */
export function setLocale(locale: string): void {
  const code = locale.toLowerCase().split(/[-_]/)[0] ?? 'en';
  const found = LANGUAGES[code];
  strings = found ?? en;
  language = found ? code : 'en';
  try {
    numbers = new Intl.NumberFormat(found ? locale : 'en-US');
  } catch {
    numbers = new Intl.NumberFormat('en-US');
  }
  if (typeof document !== 'undefined') document.documentElement.lang = language;
}

/** Looks up a UI string and fills its `{name}` placeholders. */
export function t(key: StringKey, params?: StringParams): string {
  return format(strings[key] ?? en[key], params);
}

/** Display name of an upgrade. */
export function upgradeName(id: UpgradeId): string {
  return t(`upgradeName.${id}` as StringKey);
}

/** A whole number of dollars as shown everywhere: thousands separated ("12,500"), without the "$". */
export function cash(n: number): string {
  return numbers.format(Math.round(n));
}

/** A price or reward: "$12,500". */
export function money(n: number): string {
  return `$${cash(n)}`;
}

/** Display name of an item. */
export function itemName(item: ItemId): string {
  return t(`item.${item}` as StringKey);
}

/** Replaces `{name}` with `params.name`; unknown placeholders are left as they are. */
export function format(template: string, params?: StringParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Fills `key` with an item's name written as a word inside a sentence ("Find titanium"): lowercase, by the
 * language's own rules, unless the template starts with it or the language capitalizes nouns (German).
 */
export function withItemInText(key: StringKey, param: string, item: ItemId, params?: StringParams): string {
  const name = itemName(item);
  const first = (strings[key] ?? en[key]).startsWith(`{${param}}`);
  const word = first || language === 'de' ? name : name.toLocaleLowerCase(language);
  return t(key, { ...params, [param]: word });
}
