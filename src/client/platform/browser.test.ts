import { describe, expect, it, vi } from 'vitest';
import { browserPlatformFromLocation, createBrowserPlatform } from './browser';

describe('browser platform', () => {
  it('expand navigates to game.html next to the current page, keeping the scenario', () => {
    const navigate = vi.fn();
    window.history.pushState({}, '', '/client/splash.html?scenario=solved&puzzle=2');
    createBrowserPlatform({ navigate }).expand(new Event('click'));
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(`${window.location.origin}/client/game.html?scenario=solved&puzzle=2`);
  });

  it('expand uses an explicit game URL when given', () => {
    const navigate = vi.fn();
    createBrowserPlatform({ navigate, gameUrl: 'https://example.test/game' }).expand(new Event('click'));
    expect(navigate).toHaveBeenCalledWith('https://example.test/game');
  });

  it('lets the player comment unless told otherwise', async () => {
    expect(await createBrowserPlatform().canCommentAsPlayer(new Event('click'))).toBe(true);
    expect(await createBrowserPlatform({ canComment: false }).canCommentAsPlayer(new Event('click'))).toBe(false);
    expect(await browserPlatformFromLocation('?comment=denied').canCommentAsPlayer(new Event('click'))).toBe(false);
    expect(await browserPlatformFromLocation('?scenario=solved').canCommentAsPlayer(new Event('click'))).toBe(true);
  });

  it('copy writes to the clipboard and surfaces a refusal', async () => {
    const written: string[] = [];
    const ok = createBrowserPlatform({ writeClipboard: (t) => (written.push(t), Promise.resolve()) });
    await ok.copy('SignalCraft #1');
    expect(written).toEqual(['SignalCraft #1']);
    const refused = createBrowserPlatform({ writeClipboard: () => Promise.reject(new Error('denied')) });
    await expect(refused.copy('x')).rejects.toThrow('denied');
  });

  it('showLogin calls the stand-in', () => {
    const showLogin = vi.fn();
    createBrowserPlatform({ showLogin }).showLogin();
    expect(showLogin).toHaveBeenCalledOnce();
  });
});
