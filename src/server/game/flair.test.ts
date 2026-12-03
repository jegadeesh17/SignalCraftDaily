import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeReddit } from '../platform/fake-reddit';
import { createMemoryRedis } from '../store/memory-redis';
import { createResultStore } from '../store/results';
import {
  afterReveal,
  afterSolve,
  isOwnStreakFlair,
  promptOnGame,
  streakFlairText,
  toggleFlair,
} from './flair';

function setup(flairs: Record<string, string> = {}) {
  const store = createResultStore(createMemoryRedis());
  const reddit = createFakeReddit({ flairs });
  return { store, reddit };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('streakFlairText and isOwnStreakFlair', () => {
  it('formats and recognises SignalCraft streak flair text', () => {
    expect(streakFlairText(0)).toBe('SignalCraft streak 0');
    expect(streakFlairText(5)).toBe('SignalCraft streak 5');
    expect(isOwnStreakFlair('SignalCraft streak 0')).toBe(true);
    expect(isOwnStreakFlair('SignalCraft streak 12')).toBe(true);
    expect(isOwnStreakFlair('Cable wrangler')).toBe(false);
    expect(isOwnStreakFlair('SignalCraft streak')).toBe(false);
    expect(isOwnStreakFlair(null)).toBe(false);
  });
});

describe('promptOnGame', () => {
  it('AC-80: reads currentFlair only for a solved today puzzle when pref is unset', async () => {
    const { store, reddit } = setup({ ada: 'Cable wrangler' });
    expect(
      await promptOnGame(
        { store, reddit },
        { userId: 'u1', username: 'ada', isToday: true, state: 'solved', flair: 'unset' },
      ),
    ).toEqual({ flair: 'unset', flairPrompt: { currentFlair: 'Cable wrangler' } });
    expect(reddit.callsTo('currentFlair')).toHaveLength(1);

    // Does not call Reddit when not solved, archive, or already answered.
    reddit.calls.length = 0;
    expect(
      await promptOnGame(
        { store, reddit },
        { userId: 'u1', username: 'ada', isToday: true, state: 'new', flair: 'unset' },
      ),
    ).toEqual({ flair: 'unset', flairPrompt: null });
    expect(
      await promptOnGame(
        { store, reddit },
        { userId: 'u1', username: 'ada', isToday: false, state: 'solved', flair: 'unset' },
      ),
    ).toEqual({ flair: 'unset', flairPrompt: null });
    expect(
      await promptOnGame(
        { store, reddit },
        { userId: 'u1', username: 'ada', isToday: true, state: 'solved', flair: 'on' },
      ),
    ).toEqual({ flair: 'on', flairPrompt: null });
    expect(reddit.callsTo('currentFlair')).toHaveLength(0);
  });

  it('AC-117: suppresses replacement warning when currentFlair is our own streak text', async () => {
    const { store, reddit } = setup({ ada: 'SignalCraft streak 4' });
    expect(
      await promptOnGame(
        { store, reddit },
        { userId: 'u1', username: 'ada', isToday: true, state: 'solved', flair: 'unset' },
      ),
    ).toEqual({ flair: 'unset', flairPrompt: { currentFlair: null } });
  });

  it('AC-81: marks flair unavailable and logs when currentFlair fails', async () => {
    const { store, reddit } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    reddit.failWith('currentFlair', new Error('reddit down'));

    expect(
      await promptOnGame(
        { store, reddit },
        { userId: 'u1', username: 'ada', isToday: true, state: 'solved', flair: 'unset' },
      ),
    ).toEqual({ flair: 'unavailable', flairPrompt: null });
    expect((await store.playerView('u1', 1, 1)).flair).toBe('unavailable');
    expect(logged).toHaveBeenCalled();
  });
});

describe('toggleFlair', () => {
  it('AC-111, AC-112: accepts with prevFlair stored, updates on toggle off and back on', async () => {
    const { store, reddit } = setup({ ada: 'Cable wrangler' });
    await store.recordSolve('u1', {
      puzzle: 1,
      par: 3,
      partsUsed: 3,
      placements: [],
      onDay: true,
      at: new Date('2026-12-08T10:00:00Z'),
    });

    expect(await toggleFlair({ store, reddit }, { userId: 'u1', username: 'ada', on: true, today: 1 })).toBe('on');
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 1');
    expect(await store.playerView('u1', 1, 1)).toMatchObject({ flair: 'on', prevFlair: 'Cable wrangler' });

    // Turning off restores prevFlair text.
    expect(await toggleFlair({ store, reddit }, { userId: 'u1', username: 'ada', on: false, today: 1 })).toBe('off');
    expect(await reddit.currentFlair('ada')).toBe('Cable wrangler');
    expect(await store.playerView('u1', 1, 1)).toMatchObject({ flair: 'off', prevFlair: null });
  });

  it('AC-112: turning off clears flair when the player had no prior flair', async () => {
    const { store, reddit } = setup();
    await store.recordSolve('u1', {
      puzzle: 1,
      par: 3,
      partsUsed: 3,
      placements: [],
      onDay: true,
      at: new Date('2026-12-08T10:00:00Z'),
    });

    await toggleFlair({ store, reddit }, { userId: 'u1', username: 'ada', on: true, today: 1 });
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 1');

    await toggleFlair({ store, reddit }, { userId: 'u1', username: 'ada', on: false, today: 1 });
    expect(await reddit.currentFlair('ada')).toBeNull();
    expect(reddit.callsTo('setFlairText').at(-1)?.args).toEqual(['ada', null]);
  });

  it('AC-117: does not store our own streak text as prevFlair when accepting', async () => {
    const { store, reddit } = setup({ ada: 'SignalCraft streak 2' });
    await toggleFlair({ store, reddit }, { userId: 'u1', username: 'ada', on: true, today: 1 });
    expect(await store.playerView('u1', 1, 1)).toMatchObject({ flair: 'on', prevFlair: null });

    await toggleFlair({ store, reddit }, { userId: 'u1', username: 'ada', on: false, today: 1 });
    expect(await reddit.currentFlair('ada')).toBeNull();
  });

  it('AC-111: "Not now" from unset stores off without touching Reddit', async () => {
    const { store, reddit } = setup({ ada: 'Cable wrangler' });
    expect(await toggleFlair({ store, reddit }, { userId: 'u1', username: 'ada', on: false, today: 1 })).toBe('off');
    expect(reddit.calls).toEqual([]);
    expect(await reddit.currentFlair('ada')).toBe('Cable wrangler');
    expect(await store.playerView('u1', 1, 1)).toMatchObject({ flair: 'off', prevFlair: null });
  });

  it('AC-81: stores unavailable and logs when setFlairText returns unavailable or throws, or username is empty', async () => {
    const { store, reddit } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    reddit.failWith('setFlairText', 'unavailable');
    expect(await toggleFlair({ store, reddit }, { userId: 'u1', username: 'ada', on: true, today: 1 })).toBe(
      'unavailable',
    );
    expect((await store.playerView('u1', 1, 1)).flair).toBe('unavailable');
    expect(logged).toHaveBeenCalledTimes(1);

    // Also when username is missing/empty (invalid input boundary).
    reddit.failWith('setFlairText', null);
    await store.setPref('u2', { flair: 'unset' });
    expect(await toggleFlair({ store, reddit }, { userId: 'u2', username: '   ', on: true, today: 1 })).toBe(
      'unavailable',
    );
    expect((await store.playerView('u2', 1, 1)).flair).toBe('unavailable');
    expect(logged).toHaveBeenCalledTimes(2);
  });
});

describe('afterSolve and afterReveal', () => {
  it('AC-80, AC-111, AC-81: prompts on firstOnDay when unset, updates flair on streak change when on, and never throws', async () => {
    const { store, reddit } = setup({ ada: 'Mod' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // First on-day solve with unset -> returns prompt.
    const prompt = await afterSolve(
      { store, reddit },
      { userId: 'u1', username: 'ada', flair: 'unset', firstOnDay: true, streakChanged: true, streak: 1 },
    );
    expect(prompt).toEqual({ currentFlair: 'Mod' });

    // Second solve on same day -> no prompt.
    expect(
      await afterSolve(
        { store, reddit },
        { userId: 'u1', username: 'ada', flair: 'unset', firstOnDay: false, streakChanged: false, streak: 1 },
      ),
    ).toBeNull();

    // When pref is on and streak changed -> updates flair; when streak unchanged -> no Reddit call.
    reddit.calls.length = 0;
    await afterSolve(
      { store, reddit },
      { userId: 'u1', username: 'ada', flair: 'on', firstOnDay: false, streakChanged: false, streak: 1 },
    );
    expect(reddit.calls).toEqual([]);

    await afterSolve(
      { store, reddit },
      { userId: 'u1', username: 'ada', flair: 'on', firstOnDay: true, streakChanged: true, streak: 2 },
    );
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 2');

    // Reveal streak drop updates flair to 0; off does not; failures log & mark unavailable without throwing.
    await afterReveal(
      { store, reddit },
      { userId: 'u1', username: 'ada', flair: 'off', streakChanged: true, streak: 0 },
    );
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 2');

    reddit.failWith('setFlairText', new Error('network error'));
    await expect(
      afterReveal(
        { store, reddit },
        { userId: 'u1', username: 'ada', flair: 'on', streakChanged: true, streak: 0 },
      ),
    ).resolves.toBeUndefined();
    expect((await store.playerView('u1', 1, 1)).flair).toBe('unavailable');
    expect(logged).toHaveBeenCalled();
  });
});
