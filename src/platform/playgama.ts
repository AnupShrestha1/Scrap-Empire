import type { PlaygamaBridge } from '@playgama/bridge';
import { browserStorage } from './local';
import { memoryStorage } from './memoryStorage';
import type { KeyValueStore, Platform } from './Platform';

/**
 * Playgama, through its Bridge SDK (https://wiki.playgama.com/playgama/bridge-sdk/api.md), shipped inside
 * the zip (playgama-bridge.js, the first script in <head>). It follows their required steps:
 *   - saves only through Bridge storage (no localStorage), every key read in one call at startup;
 *   - the language from the platform;
 *   - silent while the platform says audio is off, while it pauses the game, and during an ad;
 *   - loading progress, then `game_ready` once the yard is on screen;
 *   - the rewarded video only where it's supported, paid out only on the `rewarded` state.
 *   - interstitials only at natural pauses (PLAY on the main menu, CONTINUE in the settings window), with
 *     Bridge alone deciding how often (Playgama asks games not to add cooldowns of their own).
 */
export class PlaygamaPlatform implements Platform {
  readonly name = 'playgama';
  readonly locale: string;
  readonly device: 'desktop' | 'tablet' | 'mobile' | undefined;
  readonly escapeKey = false;
  private playing = false;
  private inAd = false;
  private readonly pauseListeners: ((paused: boolean) => void)[] = [];

  constructor(
    private readonly bridge: PlaygamaBridge,
    readonly storage: KeyValueStore,
  ) {
    this.locale = bridge.platform.language || navigator.language || 'en';
    const type = bridge.device.type;
    this.device = type === 'mobile' || type === 'tablet' ? type : type ? 'desktop' : undefined;
    bridge.platform.on(bridge.EVENT_NAME.PAUSE_STATE_CHANGED, (paused: unknown) => {
      for (const listener of this.pauseListeners) listener(paused === true);
    });
  }

  loadingStart(): void {}

  loadingProgress(percent: number): void {
    this.bridge.setGameLoadingProgress(Math.max(0, Math.min(100, Math.round(percent))));
  }

  /** The first playable frame is up and the loading screen gone. */
  loadingStop(): void {
    void this.bridge.platform.sendMessage(this.bridge.PLATFORM_MESSAGE.GAME_READY).catch((err: unknown) => {
      console.warn('Playgama game_ready failed', err);
    });
  }

  gameplayStart(): void {
    if (this.playing) return;
    this.playing = true;
    void this.bridge.platform.sendMessage(this.bridge.PLATFORM_MESSAGE.GAMEPLAY_STARTED).catch(() => {});
  }

  gameplayStop(): void {
    if (!this.playing) return;
    this.playing = false;
    void this.bridge.platform.sendMessage(this.bridge.PLATFORM_MESSAGE.GAMEPLAY_STOPPED).catch(() => {});
  }

  happytime(): void {}
  progress(): void {}

  audioMuted(): boolean {
    return this.inAd || !this.bridge.platform.isAudioEnabled || this.bridge.platform.isPaused;
  }

  onPauseChange(listener: (paused: boolean) => void): void {
    this.pauseListeners.push(listener);
  }

  get rewardedAds(): boolean {
    return this.bridge.advertisement.isRewardedSupported;
  }

  /** Resolves once the ad closed or failed, or at once if Bridge shows none (unsupported, too soon). */
  interstitialBreak(): Promise<void> {
    const ad = this.bridge.advertisement;
    if (!ad.isInterstitialSupported) return Promise.resolve();
    const STATE = this.bridge.INTERSTITIAL_STATE;
    const event = this.bridge.EVENT_NAME.INTERSTITIAL_STATE_CHANGED;
    return new Promise((resolve) => {
      let started = false;
      const finish = () => {
        ad.off(event, onState);
        clearTimeout(timer);
        this.inAd = false;
        resolve();
      };
      const onState = (state: unknown) => {
        if (state === STATE.LOADING || state === STATE.OPENED) started = true;
        if (state === STATE.OPENED) this.inAd = true;
        else if (state === STATE.CLOSED || state === STATE.FAILED) finish();
      };
      // Bridge skips the ad without a word when it's too soon after the last one: carry on if nothing starts.
      const timer = setTimeout(() => {
        if (!started) finish();
      }, 300);
      ad.on(event, onState);
      try {
        ad.showInterstitial();
      } catch (err) {
        console.warn('Playgama interstitial failed', err);
        finish();
      }
    });
  }

  /** Resolves when the ad closes or fails: true only if Bridge reported `rewarded` on the way. */
  rewardedBreak(): Promise<boolean> {
    const ad = this.bridge.advertisement;
    const STATE = this.bridge.REWARDED_STATE;
    const event = this.bridge.EVENT_NAME.REWARDED_STATE_CHANGED;
    return new Promise((resolve) => {
      let earned = false;
      const onState = (state: unknown) => {
        if (state === STATE.OPENED) this.inAd = true;
        else if (state === STATE.REWARDED) earned = true;
        else if (state === STATE.CLOSED || state === STATE.FAILED) {
          ad.off(event, onState);
          this.inAd = false;
          resolve(earned);
        }
      };
      ad.on(event, onState);
      try {
        ad.showRewarded();
      } catch (err) {
        console.warn('Playgama rewarded ad failed', err);
        ad.off(event, onState);
        this.inAd = false;
        resolve(false);
      }
    });
  }
}

/**
 * Bridge storage is asynchronous and the game reads its saves synchronously, so every key is read once at
 * startup (one `storage.get` call, as Playgama asks) into memory; writes update memory at once and go on
 * to Bridge, which batches them. If Bridge storage fails to load, the browser's storage keeps progress.
 */
export async function bridgeStorage(bridge: PlaygamaBridge, keys: readonly string[]): Promise<KeyValueStore> {
  let values: unknown;
  try {
    values = await bridge.storage.get([...keys], false);
  } catch (err) {
    console.warn('Playgama storage failed to load; saving in the browser', err);
    return browserStorage();
  }
  const cache = memoryStorage();
  const list = Array.isArray(values) ? values : [values];
  keys.forEach((key, i) => {
    const value = list[i];
    if (typeof value === 'string') cache.setItem(key, value);
    else if (value != null) cache.setItem(key, JSON.stringify(value));
  });
  const report = (err: unknown) => console.warn('Playgama storage write failed', err);
  return {
    getItem: (key) => cache.getItem(key),
    setItem: (key, value) => {
      cache.setItem(key, value);
      bridge.storage.set(key, value).catch(report);
    },
    removeItem: (key) => {
      cache.removeItem(key);
      bridge.storage.delete(key).catch(report);
    },
  };
}
