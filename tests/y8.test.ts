import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../src/platform/memoryStorage';
import { Y8Platform, type Y8Ad, type Y8Sdk } from '../src/platform/y8';

/** Y8 with an SDK that hands each requested ad to `play`. */
function y8(play: (ad: Y8Ad) => void) {
  const sdk: Y8Sdk = {
    init: async () => {},
    getPlatformLocale: async () => 'en',
    showAd: async (ad) => play(ad),
  };
  const platform = new Y8Platform(sdk, 'en', memoryStorage());
  const pauses: boolean[] = [];
  platform.onPauseChange((p) => pauses.push(p));
  return { platform, pauses };
}

describe('Y8', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('pays the reward only for a video watched to the end, silent and paused while it plays', async () => {
    let ad!: Y8Ad;
    const { platform, pauses } = y8((a) => (ad = a));
    const result = platform.rewardedBreak();
    ad.beforeReward!(() => ad.beforeAd!());
    expect(platform.audioMuted()).toBe(true);
    // Longer than the wait for an ad to start: a video that's playing is never cut short.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(platform.audioMuted()).toBe(true);
    ad.adViewed!();
    ad.afterAd!();
    ad.adBreakDone!({ breakStatus: 'viewed' });
    expect(await result).toBe(true);
    expect(platform.audioMuted()).toBe(false);
    expect(pauses).toEqual([true, false]);
  });

  it('pays nothing for a dismissed video', async () => {
    const { platform } = y8((ad) => {
      ad.beforeAd!();
      ad.adDismissed?.();
      ad.afterAd!();
      ad.adBreakDone!({ breakStatus: 'dismissed' });
    });
    expect(await platform.rewardedBreak()).toBe(false);
  });

  it('carries on at once when Y8 skips the ad, without pausing', async () => {
    const { platform, pauses } = y8((ad) => ad.adBreakDone!({ breakStatus: 'frequencyCapped' }));
    await platform.interstitialBreak();
    expect(pauses).toEqual([]);
  });

  it('carries on when nothing calls back (an ad blocker), and never shows a video that comes too late', async () => {
    let ad!: Y8Ad;
    const { platform } = y8((a) => (ad = a));
    const result = platform.rewardedBreak();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toBe(false);
    const show = vi.fn();
    ad.beforeReward!(show);
    expect(show).not.toHaveBeenCalled();
  });

  it('pauses the game for an interstitial that starts late', async () => {
    let ad!: Y8Ad;
    const { platform, pauses } = y8((a) => (ad = a));
    const result = platform.interstitialBreak();
    await vi.advanceTimersByTimeAsync(5_000);
    await result;
    ad.beforeAd!();
    ad.afterAd!();
    expect(pauses).toEqual([true, false]);
  });

  it('has no ads without the SDK', async () => {
    const platform = new Y8Platform(undefined, 'en', memoryStorage());
    expect(platform.rewardedAds).toBe(false);
    await platform.interstitialBreak();
    expect(await platform.rewardedBreak()).toBe(false);
  });

  it('pauses and goes silent when the window loses focus or is hidden, until both are back', () => {
    const { platform, pauses } = y8(() => {});
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { hidden: false });
    platform.watchFocus(win as Window, doc as unknown as Document);
    win.dispatchEvent(new Event('blur'));
    expect(platform.audioMuted()).toBe(true);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('focus'));
    expect(platform.audioMuted()).toBe(true);
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(platform.audioMuted()).toBe(false);
    expect(pauses).toEqual([true, false]);
  });
});
