// The parts of the CrazyGames HTML5 SDK v3 that the game uses. https://docs.crazygames.com/sdk/intro/

export interface CrazyGamesSettings {
  /** The portal's mute switch: the game must stay silent, whatever its own sound setting says. */
  readonly muteAudio?: boolean;
}

export interface CrazyGamesAdError {
  /** adsDisabled (Basic Launch), unfilled, adblock, adCooldown or other. */
  readonly code: string;
  readonly message?: string;
}

export interface CrazyGamesSdk {
  init(): Promise<void>;
  /** 'local' on localhost, 'crazygames' on their domains, 'disabled' anywhere else (calls throw). */
  readonly environment: 'uninitialized' | 'local' | 'crazygames' | 'disabled';
  readonly game: {
    loadingStart(): void;
    loadingStop(): void;
    /** On play starting or resuming. */
    gameplayStart(): void;
    /** On every break (menus, pause); not on tab switches, which the portal handles. */
    gameplayStop(): void;
    /** A moment of celebration (a level-up); used sparingly. */
    happytime(): void;
    readonly settings?: CrazyGamesSettings;
    /** How far through the game the player is, 0..100; 100 only at a real completion. */
    reportGameCompletedPercentage?(percent: number): void;
  };
  readonly ad: {
    /** Without an adError callback the SDK calls adFinished on errors too, so always pass one. */
    requestAd(
      type: 'midgame' | 'rewarded',
      callbacks: { adStarted?: () => void; adFinished?: () => void; adError?: (error: CrazyGamesAdError) => void },
    ): void;
    hasAdblock(): Promise<boolean>;
  };
  /**
   * Mirrors localStorage: guests are stored locally, logged-in players sync to their account. 1 MB limit.
   * Throws (dataModuleDisabled) unless the submission turned on "Progress Save: Data Module".
   */
  readonly data: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
  readonly user: {
    readonly systemInfo?: { readonly locale?: string; readonly device?: { readonly type?: string } };
  };
}

declare global {
  interface Window {
    CrazyGames?: { SDK: CrazyGamesSdk };
  }
}
