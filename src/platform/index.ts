import { CrazyGamesPlatform } from './crazygames';
import { LocalPlatform } from './local';
import { PokiPlatform } from './poki';
import type { Platform } from './Platform';

export type { KeyValueStore, Platform } from './Platform';

const SDK_INIT_TIMEOUT_MS = 5000;

/**
 * Uses the Poki or CrazyGames SDK when the page loaded it (`--mode poki` / `--mode crazygames` builds).
 * Anything else, including a failed or slow SDK, falls back to the local platform so the game still runs.
 */
export async function createPlatform(): Promise<Platform> {
  // Poki (`--mode poki` builds): the game loads whether or not the SDK starts (e.g. under an ad blocker).
  const poki = window.PokiSDK;
  if (poki) {
    try {
      await withTimeout(poki.init(), SDK_INIT_TIMEOUT_MS);
    } catch (err) {
      console.warn('Poki SDK did not start; loading anyway', err);
    }
    return new PokiPlatform(poki);
  }
  const sdk = window.CrazyGames?.SDK;
  if (sdk) {
    try {
      await withTimeout(sdk.init(), SDK_INIT_TIMEOUT_MS);
      if (sdk.environment !== 'disabled') return new CrazyGamesPlatform(sdk);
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
