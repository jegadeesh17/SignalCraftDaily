import type { GameApi } from './api/gameApi';
import type { ClientPlatform } from './platform/platform';

export interface ClientServices {
  api: GameApi;
  platform: ClientPlatform;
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
    return { api: createMockApiFromLocation(search), platform: browserPlatformFromLocation(search) };
  }
  const [{ createHttpApi }, { createDevvitPlatform }] = await Promise.all([
    import('./api/http'),
    import('./platform/devvit'),
  ]);
  return { api: createHttpApi(), platform: createDevvitPlatform() };
}
