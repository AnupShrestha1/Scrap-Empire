import { SAVE } from './config';
import { DEFAULT_LOOK, cleanName, toLook, type Look } from './data/looks';
import type { KeyValueStore } from './platform';

/** Player preferences. Kept apart from the game save, so resetting a game keeps them. */
export interface Settings {
  /** Sound effects. */
  sound: boolean;
  music: boolean;
  hints: boolean;
  /** The player character's look (Customize). */
  look: Look;
  /** The player's name, on the main menu's nameplate; empty until they choose one. */
  name: string;
  /** Has walked once, so the first-seconds movement hint (ui/move-hint.ts) is done with. */
  moved: boolean;
}

export const SETTINGS_KEY = `${SAVE.keyPrefix}settings`;
const KEY = SETTINGS_KEY;
const DEFAULTS: Settings = { sound: true, music: true, hints: true, look: DEFAULT_LOOK, name: '', moved: false };

export class SettingsStore {
  private current: Settings;

  constructor(private readonly storage: KeyValueStore) {
    this.current = { ...DEFAULTS, ...this.read() };
  }

  get value(): Readonly<Settings> {
    return this.current;
  }

  set(patch: Partial<Settings>): void {
    this.current = { ...this.current, ...patch };
    try {
      this.storage.setItem(KEY, JSON.stringify(this.current));
    } catch {
      // Preferences are nice to keep but not worth interrupting play for.
    }
  }

  private read(): Partial<Settings> {
    try {
      const raw = this.storage.getItem(KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (typeof parsed !== 'object' || parsed === null) return {};
      const { sound, music, hints, look, name, moved } = parsed as Record<string, unknown>;
      const whole = toLook(look);
      return {
        ...(whole ? { look: whole } : {}),
        ...(typeof name === 'string' ? { name: cleanName(name) } : {}),
        ...(typeof sound === 'boolean' ? { sound } : {}),
        ...(typeof music === 'boolean' ? { music } : {}),
        ...(typeof hints === 'boolean' ? { hints } : {}),
        ...(typeof moved === 'boolean' ? { moved } : {}),
      };
    } catch {
      return {};
    }
  }
}
