/** The part of the localStorage API that saves need. The CrazyGames Data module has the same shape. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Everything the game needs from the site it runs on. Nothing outside src/platform talks to a portal SDK.
 */
export interface Platform {
  readonly name: 'local' | 'crazygames';
  readonly storage: KeyValueStore;
  /** BCP 47 locale such as "en-US". */
  readonly locale: string;
  loadingStart(): void;
  loadingStop(): void;
  /** Call when play starts or resumes after a menu or pause. */
  gameplayStart(): void;
  /** Call at every break in play (menu, pause). Not for tab switches; the portal handles those. */
  gameplayStop(): void;
  /** A moment worth celebrating (a level-up); the portal may mark it. */
  happytime(): void;
  /** True when the portal wants the game silent (its mute setting, or an ad playing), whatever the in-game setting says. */
  audioMuted(): boolean;
  /** Whether rewarded videos are on offer here. */
  readonly rewardedAds: boolean;
  /** A rewarded video the player chose; resolves true when it played to the end and the reward is due. */
  rewardedBreak(): Promise<boolean>;
}
