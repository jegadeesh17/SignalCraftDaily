import { afterEach, describe, expect, it, vi } from 'vitest';
import { boot } from './boot';

describe('boot', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.pushState({}, '', '/');
  });

  it('loads the mock API and browser platform in mock mode, configured from the URL', async () => {
    vi.stubEnv('MODE', 'mock');
    window.history.pushState({}, '', '/client/game.html?puzzle=2&scenario=returning&latency=0');
    const { api, platform } = await boot();
    const game = await api.game();
    expect(game.puzzle.number).toBe(2);
    expect(game.player?.streak).toBe(4);
    expect(typeof platform.expand).toBe('function');
  });

  it('surfaces a bad mock URL instead of playing a default', async () => {
    vi.stubEnv('MODE', 'mock');
    window.history.pushState({}, '', '/client/game.html?scenario=typo');
    await expect(boot()).rejects.toThrow(/scenario/);
  });
});
