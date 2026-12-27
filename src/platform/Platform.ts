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
  readonly name: 'local' | 'crazygames' | 'playgama' | 'y8';
  readonly storage: KeyValueStore;
  /** BCP 47 locale such as "en-US". */
  readonly locale: string;
  /** The device as the portal sees it, or undefined where there's no portal to ask. */
  readonly device: 'desktop' | 'tablet' | 'mobile' | undefined;
  loadingStart(): void;
  /** Loading screen progress, 0..100, for portals that show their own (Playgama). */
  loadingProgress?(percent: number): void;
  loadingStop(): void;
  /** Call when play starts or resumes after a menu or pause. */
  gameplayStart(): void;
  /** Call at every break in play (menu, pause). Not for tab switches; the portal handles those. */
  gameplayStop(): void;
  /** The portal paused or resumed the game (Playgama: tab hidden, its own overlays; Y8: focus lost, an ad). */
  onPauseChange?(listener: (paused: boolean) => void): void;
  /** False where the portal forbids the Esc key (Playgama: it leaves fullscreen there). Default true. */
  readonly escapeKey?: boolean;
  /** A moment worth celebrating (a level-up); the portal may mark it. */
  happytime(): void;
  /** How far through the game the player is, 0..100 (only ever moves forward). */
  progress(percent: number): void;
  /** True when the portal wants the game silent (its mute setting, or an ad playing), whatever the in-game setting says. */
  audioMuted(): boolean;
  /** Whether rewarded videos are on offer here. */
  readonly rewardedAds: boolean;
  /** A full-screen ad at a natural pause, where the portal asks for them (Playgama, Y8); resolves when it's over or skipped. */
  interstitialBreak?(): Promise<void>;
  /** A rewarded video the player chose; resolves true when it played to the end and the reward is due. */
  rewardedBreak(): Promise<boolean>;
}
