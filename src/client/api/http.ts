import type { GameApi } from './gameApi';

/** The live adapter: same-origin `fetch` to the game server. Not built yet. */
export function createHttpApi(): GameApi {
  const notImplemented = (): Promise<never> =>
    Promise.reject(new Error('The HTTP GameApi adapter is not implemented yet'));
  return {
    splash: notImplemented,
    game: notImplemented,
    solve: notImplemented,
    tutorialDone: notImplemented,
    reveal: notImplemented,
    share: notImplemented,
    setFlair: notImplemented,
  };
}
