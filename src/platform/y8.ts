import { browserStorage } from './local';
import type { KeyValueStore, Platform } from './Platform';

/** The parts of Y8's Minimal SDK 2.0 the game uses. https://docs.y8.com/sdk/intro/ */
export interface Y8Sdk {
  init(app: { appId: string; autoLogin?: boolean }, ads?: { gameId: string; preloadAdBreaks?: 'on' | 'auto'; sound?: 'on' | 'off' }): Promise<void>;
  /** The language of the Y8 site the player is on ("en" if unknown). */
  getPlatformLocale(): Promise<string>;
  showAd(ad: Y8Ad): Promise<void>;
}

export interface Y8Ad {
  type: 'start' | 'pause' | 'next' | 'browse' | 'reward';
  name: string;
  /** Not called when no ad plays. */
  beforeAd?: () => void;
  /** May be called even when no ad played. */
  afterAd?: () => void;
  /** Rewarded only: nothing shows until `show` is called. */
  beforeReward?: (show: () => void) => void;
  /** Rewarded only: watched to the end. */
  adViewed?: () => void;
  adDismissed?: () => void;
  adBreakDone?: (info: { breakStatus?: string }) => void;
}

declare global {
  interface Window {
    y8?: { sdk(): Y8Sdk };
  }
}

/** How long to wait for an ad to start. With an ad blocker Y8 may never call back at all. */
const AD_START_MS = { interstitial: 1500, rewarded: 6000 } as const;

/**
 * Y8, through its own SDK (served from cdn.y8.com, as its docs ask). Its rules (https://docs.y8.com):
 *   - the game pauses and goes silent when the tab is hidden, the window loses focus, or an ad plays;
 *   - interstitials only after a button the player pressed (PLAY, CONTINUE); Y8 decides how often;
 *   - the rewarded video is optional and pays out only on `adViewed`;
 *   - guests can play: progress is kept in the browser and there's no login.
 * `sdk` is undefined when it's blocked, failed or has no IDs yet: the game then plays without ads.
 */
export class Y8Platform implements Platform {
  readonly name = 'y8';
  readonly device = undefined;
  private inAd = false;
  private hidden = false;
  private blurred = false;
  private wasPaused = false;
  private readonly pauseListeners: ((paused: boolean) => void)[] = [];

  constructor(
    private readonly sdk: Y8Sdk | undefined,
    readonly locale: string,
    readonly storage: KeyValueStore = browserStorage(),
  ) {}

  /** Follows the page's focus and visibility. */
  watchFocus(win: Window, doc: Document): void {
    win.addEventListener('blur', () => {
      // An ad takes the focus itself; it has its own pause.
      if (!this.inAd) this.blurred = true;
      this.update();
    });
    win.addEventListener('focus', () => {
      this.blurred = false;
      this.update();
    });
    doc.addEventListener('visibilitychange', () => {
      this.hidden = doc.hidden;
      this.update();
    });
  }

  loadingStart(): void {}
  loadingStop(): void {}
  gameplayStart(): void {}
  gameplayStop(): void {}
  happytime(): void {}
  progress(): void {}

  audioMuted(): boolean {
    return this.inAd || this.hidden || this.blurred;
  }

  onPauseChange(listener: (paused: boolean) => void): void {
    this.pauseListeners.push(listener);
  }

  get rewardedAds(): boolean {
    return this.sdk !== undefined;
  }

  async interstitialBreak(): Promise<void> {
    await this.ad('next', 'play', AD_START_MS.interstitial);
  }

  rewardedBreak(): Promise<boolean> {
    return this.ad('reward', 'double-earnings', AD_START_MS.rewarded);
  }

  /** Shows an ad, or carries on when there's none to show. Resolves true only if a rewarded video was watched. */
  private ad(type: 'next' | 'reward', name: string, startMs: number): Promise<boolean> {
    const sdk = this.sdk;
    if (!sdk) return Promise.resolve(false);
    return new Promise((resolve) => {
      let over = false;
      let earned = false;
      const finish = () => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        this.setInAd(false);
        resolve(earned);
      };
      const timer = setTimeout(finish, startMs);
      sdk
        .showAd({
          type,
          name,
          // An interstitial that starts after we gave up waiting still pauses the game, through the listeners.
          beforeAd: () => {
            clearTimeout(timer);
            this.setInAd(true);
          },
          afterAd: () => {
            this.setInAd(false);
            // The result arrives just after this; don't hang if it doesn't.
            setTimeout(finish, 500);
          },
          // A video that loads after we gave up isn't shown: its reward would go nowhere.
          beforeReward: (show) => {
            if (!over) show();
          },
          adViewed: () => (earned = true),
          adBreakDone: finish,
        })
        .catch((err: unknown) => {
          console.warn('Y8 ad failed', err);
          finish();
        });
    });
  }

  private setInAd(on: boolean): void {
    if (this.inAd === on) return;
    this.inAd = on;
    if (!on) {
      // The ad's frame may keep the keyboard: take it back.
      this.blurred = false;
      globalThis.window?.focus();
    }
    this.update();
  }

  private update(): void {
    const paused = this.audioMuted();
    if (paused === this.wasPaused) return;
    this.wasPaused = paused;
    for (const listener of this.pauseListeners) listener(paused);
  }
}
