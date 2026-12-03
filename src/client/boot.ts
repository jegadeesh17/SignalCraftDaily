import type { GameApi } from './api/gameApi';
import type { ClientPlatform } from './platform/platform';

/**
 * Which parts of the loop the game server behind the adapter can serve. A
 * feature that is off is not drawn at all, so the player never meets a button
 * whose route does not exist or a number the server does not compute.
 */
export interface ClientFeatures {
  /** The day streak and the wording about it. */
  streak: boolean;
  /** The Share action (`/api/share`). */
  share: boolean;
  /** The streak flair prompt and switch (`/api/flair`). */
  flair: boolean;
  /** Reveal solution (`/api/reveal`). */
  reveal: boolean;
}

/** The prototype's mock server implements everything. */
export const ALL_FEATURES: ClientFeatures = { streak: true, share: true, flair: true, reveal: true };

/** The live server's current surface: solve, save, tutorial, streaks, share and reveal. Turn each on as its route ships. */
export const LIVE_FEATURES: ClientFeatures = { streak: true, share: true, flair: false, reveal: true };

export interface ClientServices {
  api: GameApi;
  platform: ClientPlatform;
  features: ClientFeatures;
}

/**
 * Picks the adapters for this build. The prototype (`--mode mock`) loads the
 * mock API and browser platform; every other build loads the live ones. The
 * mock is only reachable through this `import()` behind the mode check, so
 * Vite drops it, and the puzzle library it carries, from production bundles.
 */
export async function boot(): Promise<ClientServices> {
  if (import.meta.env.MODE === 'mock') {
    const [{ createMockApiFromLocation }, { browserPlatformFromLocation }] = await Promise.all([
      import('./api/mock'),
      import('./platform/browser'),
    ]);
    const search = window.location.search;
    return {
      api: createMockApiFromLocation(search),
      platform: browserPlatformFromLocation(search),
      features: ALL_FEATURES,
    };
  }
  const [{ createHttpApi }, { createDevvitPlatform }] = await Promise.all([
    import('./api/http'),
    import('./platform/devvit'),
  ]);
  return { api: createHttpApi(), platform: createDevvitPlatform(), features: LIVE_FEATURES };
}
