import { ADS_LIVE, CrazyGamesPlatform } from './crazygames';
import { LocalPlatform } from './local';
import { bridgeStorage, PlaygamaPlatform } from './playgama';
import type { Platform } from './Platform';
import type { PlaygamaBridge } from '@playgama/bridge';

export type { KeyValueStore, Platform } from './Platform';

const SDK_INIT_TIMEOUT_MS = 5000;

/**
 * Uses the portal SDK the page loaded: Playgama Bridge (`--mode playgama`) or CrazyGames (`--mode
 * crazygames`). Anything else, including a failed or slow SDK, falls back to the local platform so the
 * game still runs. `keys` are every storage key the game uses (Playgama reads them all up front).
 */
export async function createPlatform(keys: readonly string[]): Promise<Platform> {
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
