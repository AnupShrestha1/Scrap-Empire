import { browserStorage } from './local';
import type { PokiSdk } from './poki-sdk';
import type { KeyValueStore, Platform } from './Platform';

/**
 * Poki: saves stay in the browser, and the SDK gets its loading, gameplay and ad events. Gameplay events
 * are never sent twice in a row (a Poki rule), and the game is silent while an ad plays.
 */
export class PokiPlatform implements Platform {
  readonly name = 'poki';
  readonly storage: KeyValueStore = browserStorage();
  readonly locale = navigator.language || 'en';
  readonly rewardedAds = true;
  private playing = false;
  private inAd = false;

  constructor(private readonly sdk: PokiSdk) {}

  loadingStart(): void {}

  loadingStop(): void {
    this.sdk.gameLoadingFinished();
  }

  gameplayStart(): void {
    if (this.playing) return;
    this.playing = true;
    this.sdk.gameplayStart();
  }

  gameplayStop(): void {
    if (!this.playing) return;
    this.playing = false;
    this.sdk.gameplayStop();
  }

  async commercialBreak(): Promise<void> {
    try {
      await this.sdk.commercialBreak(() => (this.inAd = true));
    } catch (err) {
      console.warn('Poki commercial break failed', err);
    } finally {
      this.inAd = false;
    }
  }

  async rewardedBreak(): Promise<boolean> {
    try {
      return await this.sdk.rewardedBreak(() => (this.inAd = true));
    } catch (err) {
      console.warn('Poki rewarded break failed', err);
      return false;
    } finally {
      this.inAd = false;
    }
  }

  audioMuted(): boolean {
    return this.inAd;
  }
}
