import type { CrazyGamesSdk } from './crazygames-sdk';
import { browserStorage } from './local';
import type { KeyValueStore, Platform } from './Platform';

/**
 * Whether the rewarded video is offered. CrazyGames shows no ads during the Basic Launch, and a video
 * button that does nothing isn't allowed, so it stays off until the game moves to the Full Launch.
 */
export const ADS_LIVE = false;

/**
 * CrazyGames: saves in the SDK's Data module (cloud-synced for logged-in players), loading and gameplay
 * events (never sent twice in a row), the portal's mute switch, a happy moment on level-ups, and the
 * optional rewarded video. No midgame ads: CrazyGames allows them only at natural breaks, never on menu
 * or settings buttons, and an idle yard has none.
 */
export class CrazyGamesPlatform implements Platform {
  readonly name = 'crazygames';
  readonly storage: KeyValueStore;
  readonly locale: string;
  readonly device: 'desktop' | 'tablet' | 'mobile' | undefined;
  private playing = false;
  private reported = -1;
  private inAd = false;
  private adsOn: boolean;

  constructor(
    private readonly sdk: CrazyGamesSdk,
    adblock: boolean,
  ) {
    this.storage = dataStore(sdk);
    this.locale = sdk.user.systemInfo?.locale || navigator.language || 'en';
    const type = sdk.user.systemInfo?.device?.type;
    this.device = type === 'desktop' || type === 'tablet' || type === 'mobile' ? type : undefined;
    this.adsOn = ADS_LIVE && !adblock;
  }

  loadingStart(): void {
    this.sdk.game.loadingStart();
  }

  loadingStop(): void {
    this.sdk.game.loadingStop();
  }

  gameplayStart(): void {
    if (this.playing) return;
    this.playing = true;
    this.sdk.game.gameplayStart();
  }

  gameplayStop(): void {
    if (!this.playing) return;
    this.playing = false;
    this.sdk.game.gameplayStop();
  }

  happytime(): void {
    this.sdk.game.happytime();
  }

  progress(percent: number): void {
    const pct = Math.max(0, Math.min(100, Math.floor(percent)));
    if (pct <= this.reported) return;
    this.reported = pct;
    try {
      this.sdk.game.reportGameCompletedPercentage?.(pct);
    } catch (err) {
      console.warn('CrazyGames progress report failed', err);
    }
  }

  audioMuted(): boolean {
    return this.inAd || this.sdk.game.settings?.muteAudio === true;
  }

  /** Off under an ad blocker, and for good once CrazyGames says ads are disabled here. */
  get rewardedAds(): boolean {
    return this.adsOn;
  }

  /** Pays out only when the video finished; the game is silent only while one actually plays. */
  rewardedBreak(): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (ok: boolean) => {
        this.inAd = false;
        resolve(ok);
      };
      try {
        this.sdk.ad.requestAd('rewarded', {
          adStarted: () => (this.inAd = true),
          adFinished: () => done(true),
          adError: (error) => {
            console.warn('CrazyGames rewarded ad failed', error);
            if (error.code === 'adsDisabled' || error.code === 'adblock') this.adsOn = false;
            done(false);
          },
        });
      } catch (err) {
        console.warn('CrazyGames rewarded ad failed', err);
        done(false);
      }
    });
  }
}

/**
 * The Data module, falling back to the browser's storage if it refuses (it throws when the submission
 * didn't turn on Data Module saves), so progress is never lost to a setting.
 */
function dataStore(sdk: CrazyGamesSdk): KeyValueStore {
  const fallback = browserStorage();
  let useFallback = false;
  const guard = <T>(run: (store: KeyValueStore) => T): T => {
    if (!useFallback) {
      try {
        return run(sdk.data);
      } catch (err) {
        console.warn('CrazyGames Data module unavailable; saving in the browser', err);
        useFallback = true;
      }
    }
    return run(fallback);
  };
  return {
    getItem: (key) => guard((s) => s.getItem(key)),
    setItem: (key, value) => guard((s) => s.setItem(key, value)),
    removeItem: (key) => guard((s) => s.removeItem(key)),
  };
}
