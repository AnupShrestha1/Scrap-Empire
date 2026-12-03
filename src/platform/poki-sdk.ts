// The parts of the Poki HTML5 SDK v2 that the game uses. https://developers.poki.com/guide/sdk-html5

export interface PokiSdk {
  /** Resolves when ready; rejects e.g. under an ad blocker, and the game loads anyway. */
  init(): Promise<void>;
  gameLoadingFinished(): void;
  /** On the player's first input, and on every return to play. Never twice in a row. */
  gameplayStart(): void;
  /** On every interruption (pause, menus). Never twice in a row. */
  gameplayStop(): void;
  /** Maybe an ad (Poki decides). `onStart` runs if one starts: mute and pause there. */
  commercialBreak(onStart?: () => void): Promise<void>;
  /** A video the player chose to watch; resolves true when it was shown and the reward is due. */
  rewardedBreak(onStart?: () => void): Promise<boolean>;
}

declare global {
  interface Window {
    PokiSDK?: PokiSdk;
  }
}
