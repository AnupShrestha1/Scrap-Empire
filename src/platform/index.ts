import { ADS_LIVE, CrazyGamesPlatform } from './crazygames';
import { LocalPlatform } from './local';
import { bridgeStorage, PlaygamaPlatform } from './playgama';
import type { Platform } from './Platform';
import { Y8Platform, type Y8Sdk } from './y8';
import { Y8_APP_ID, Y8_GAME_ID } from './y8-ids';
import type { PlaygamaBridge } from '@playgama/bridge';

export type { KeyValueStore, Platform } from './Platform';

const SDK_INIT_TIMEOUT_MS = 5000;

/**
 * Uses the portal SDK the page loaded: Playgama Bridge (`--mode playgama`), CrazyGames (`--mode
 * crazygames`) or Y8 (`--mode y8`). Anything else, including a failed or slow SDK, falls back to the local platform so the
 * game still runs. `keys` are every storage key the game uses (Playgama reads them all up front).
 */
export async function createPlatform(keys: readonly string[]): Promise<Platform> {
  if (import.meta.env.MODE === 'y8') return createY8();
  const bridge = (window as { bridge?: PlaygamaBridge }).bridge;
  if (bridge) {
    try {
      await withTimeout(bridge.initialize(), SDK_INIT_TIMEOUT_MS * 2);
      const storage = await withTimeout(bridgeStorage(bridge, keys), SDK_INIT_TIMEOUT_MS);
      return new PlaygamaPlatform(bridge, storage);
    } catch (err) {
      console.warn('Playgama Bridge failed to start; using the local platform', err);
    }
  }
  const sdk = window.CrazyGames?.SDK;
  if (sdk) {
    try {
      await withTimeout(sdk.init(), SDK_INIT_TIMEOUT_MS);
      if (sdk.environment !== 'disabled') {
        // Under an ad blocker the video offer is left out rather than shown and failing.
        const adblock = ADS_LIVE ? await withTimeout(sdk.ad.hasAdblock(), SDK_INIT_TIMEOUT_MS).catch(() => false) : false;
        return new CrazyGamesPlatform(sdk, adblock);
      }
      console.warn('CrazyGames SDK is disabled on this domain; using the local platform');
    } catch (err) {
      console.warn('CrazyGames SDK failed to start; using the local platform', err);
    }
  }
  return new LocalPlatform();
}

/** Y8's build: its platform even when the SDK is missing, since pausing on lost focus is a rule there too. */
async function createY8(): Promise<Platform> {
  let sdk: Y8Sdk | undefined;
  let locale = navigator.language || 'en';
  if (!Y8_APP_ID || !Y8_GAME_ID) {
    console.info('Y8 SDK not started: this build has no App ID and Game ID yet');
  } else if (!window.y8) {
    console.warn('Y8 SDK did not load; playing without it');
  } else {
    try {
      const y8 = window.y8.sdk();
      await withTimeout(
        y8.init({ appId: Y8_APP_ID, autoLogin: false }, { gameId: Y8_GAME_ID, preloadAdBreaks: 'on', sound: 'on' }),
        SDK_INIT_TIMEOUT_MS,
      );
      sdk = y8;
      locale = await withTimeout(y8.getPlatformLocale(), SDK_INIT_TIMEOUT_MS);
    } catch (err) {
      console.warn('Y8 SDK failed to start', err);
    }
  }
  const platform = new Y8Platform(sdk, locale);
  platform.watchFocus(window, document);
  return platform;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
