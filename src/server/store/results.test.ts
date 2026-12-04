import { describe, expect, it } from 'vitest';
import type { Placement } from '../../shared/engine';
import { createMemoryRedis } from './memory-redis';
import { nextBest } from './progress';
import {
  AlreadySolvedError,
  createResultStore,
  RevealedError,
  SaveBusyError,
  type VerifiedSolve,
} from './results';

const A: Placement = { row: 1, col: 1, part: 'bend', orientation: 0 };
const B: Placement = { row: 2, col: 2, part: 'splitter', orientation: 1 };
const C: Placement = { row: 3, col: 3, part: 'bridge', orientation: 0 };

function solve(partsUsed: number, placements: Placement[], over: Partial<VerifiedSolve> = {}): VerifiedSolve {
  return {
    puzzle: 7,
    par: 3,
    partsUsed,
    placements,
    onDay: true,
    at: new Date('2026-12-10T08:00:00Z'),
    ...over,
  };
}

function setup() {
  const redis = createMemoryRedis();
  return { redis, store: createResultStore(redis) };
}

describe('nextBest', () => {
  const best = { parts: 3, placements: [A, B, C] };

  it('AC-57: fewer parts replaces the best', () => {
    const better = { parts: 2, placements: [A, B] };
    expect(nextBest(best, better)).toEqual({ best: better, improved: true });
  });

  it('AC-58: equal or more parts keeps the best', () => {
    const same = { parts: 3, placements: [C, B, A] };
    const worse = { parts: 4, placements: [A, B, C, A] };
    expect(nextBest(best, same)).toEqual({ best, improved: false });
    expect(nextBest(best, worse)).toEqual({ best, improved: false });
  });

  it('treats the first solve as an improvement', () => {
    expect(nextBest(null, best)).toEqual({ best, improved: true });
  });
});

describe('results store: player view', () => {
  it('returns a new player with defaults before anything is stored', async () => {
    const { store } = setup();
    expect(await store.playerView('u1', 7, 7)).toEqual({
      state: 'new',
      best: null,
      revealedSolution: null,
      sharedParts: null,
      streak: 0,
      tutorialDone: false,
      flair: 'unset',
      prevFlair: null,
    });
  });

  it('AC-60: a solved puzzle comes back as state solved with the stored best', async () => {
    const { store } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    const view = await store.playerView('u1', 7, 7);
    expect(view.state).toBe('solved');
    expect(view.best).toEqual({ parts: 3, placements: [A, B, C] });
  });

  it('keeps puzzles and players apart', async () => {
    const { store } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    expect((await store.playerView('u1', 8, 8)).state).toBe('new');
    expect((await store.playerView('u2', 7, 7)).state).toBe('new');
  });
});

describe('results store: recording solves', () => {
  it('stores the first solve as a rank-free best and reports it as an improvement', async () => {
    const { store, redis } = setup();
    const outcome = await store.recordSolve('u1', solve(2, [A, B]));
    expect(outcome).toMatchObject({
      improved: true,
      best: { parts: 2, placements: [A, B] },
      firstOnDay: true,
    });
    expect(await redis.zScore('p:7:best', 'u1')).toBe(2);
  });

  it('firstOnDay is false for a late solve', async () => {
    const { store } = setup();
    const outcome = await store.recordSolve('u1', solve(3, [A, B, C], { onDay: false }));
    expect(outcome.firstOnDay).toBe(false);
  });

  it('AC-54: submitting the same solve twice changes nothing after the first', async () => {
    const { store, redis } = setup();
    const s = solve(3, [A, B, C]);
    await store.recordSolve('u1', s);
    const afterFirst = {
      hash: await redis.hGetAll('u:u1:puzzles'),
      score: await redis.zScore('p:7:best', 'u1'),
      count: await redis.zCard('p:7:best'),
    };
    const again = await store.recordSolve('u1', s);
    expect(again.improved).toBe(false);
    expect(again.firstOnDay).toBe(false);
    expect(again.best).toEqual({ parts: 3, placements: [A, B, C] });
    expect({
      hash: await redis.hGetAll('u:u1:puzzles'),
      score: await redis.zScore('p:7:best', 'u1'),
      count: await redis.zCard('p:7:best'),
    }).toEqual(afterFirst);
  });

  it('AC-57: a solve with fewer parts replaces the best, its placements and the stats score', async () => {
    const { store, redis } = setup();
    await store.recordSolve('u1', solve(4, [A, B, C, A]));
    const outcome = await store.recordSolve('u1', solve(2, [B, C]));
    expect(outcome.improved).toBe(true);
    expect(outcome.best).toEqual({ parts: 2, placements: [B, C] });
    expect((await store.playerView('u1', 7, 7)).best).toEqual(outcome.best);
    expect(await redis.zScore('p:7:best', 'u1')).toBe(2);
    expect(await redis.zCard('p:7:best')).toBe(1);
  });

  it('AC-58: an equal or worse solve keeps the best and reports improved false', async () => {
    const { store, redis } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    const equal = await store.recordSolve('u1', solve(3, [C, B, A]));
    const worse = await store.recordSolve('u1', solve(5, [A, A, A, A, A]));
    expect(equal.improved).toBe(false);
    expect(worse.improved).toBe(false);
    expect(worse.best).toEqual({ parts: 3, placements: [A, B, C] });
    expect((await store.playerView('u1', 7, 7)).best?.placements).toEqual([A, B, C]);
    expect(await redis.zScore('p:7:best', 'u1')).toBe(3);
  });

  it('keeps the first solve time when the best improves', async () => {
    const { store, redis } = setup();
    await store.recordSolve('u1', solve(4, [A, B, C, A]));
    await store.recordSolve('u1', solve(3, [A, B, C], { at: new Date('2026-12-11T09:00:00Z') }));
    const record = JSON.parse((await redis.hGet('u:u1:puzzles', '7')) ?? '{}') as Record<string, unknown>;
    expect(record.firstSolvedAt).toBe('2026-12-10T08:00:00.000Z');
  });

  it('writes versioned JSON under the per-user puzzles hash', async () => {
    const { store, redis } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    const record = JSON.parse((await redis.hGet('u:u1:puzzles', '7')) ?? 'null') as Record<string, unknown>;
    expect(record).toMatchObject({ v: 1, state: 'solved', bestParts: 3, bestPlacements: [A, B, C] });
  });

  it('ADR-0011: the stored record and the returned bests carry no rank', async () => {
    const { store, redis } = setup();
    const outcome = await store.recordSolve('u1', solve(2, [A, B]));
    const record = JSON.parse((await redis.hGet('u:u1:puzzles', '7')) ?? 'null') as Record<string, unknown>;
    expect(record).not.toHaveProperty('rank');
    expect(Object.keys(outcome.best).sort()).toEqual(['parts', 'placements']);
    const view = await store.playerView('u1', 7, 7);
    expect(Object.keys(view.best ?? {}).sort()).toEqual(['parts', 'placements']);
  });

  it('ADR-0011: the stored best does not depend on Par', async () => {
    const { store } = setup();
    const low = await store.recordSolve('u1', solve(3, [A, B, C], { par: 2 }));
    const high = await store.recordSolve('u2', solve(3, [A, B, C], { par: 5 }));
    expect(low.best).toEqual(high.best);
  });

  it('reads a stored record that has no rank field as a valid best', async () => {
    const { store, redis } = setup();
    await redis.hSet('u:u1:puzzles', {
      '7': JSON.stringify({
        v: 1,
        state: 'solved',
        bestParts: 3,
        bestPlacements: [A, B, C],
        firstSolvedAt: '2026-12-10T08:00:00.000Z',
        sharedParts: null,
      }),
    });
    expect((await store.playerView('u1', 7, 7)).best).toEqual({ parts: 3, placements: [A, B, C] });
  });

  it('rejects a solve whose part count is not a positive whole number', async () => {
    const { store, redis } = setup();
    await expect(store.recordSolve('u1', solve(0, []))).rejects.toThrow(RangeError);
    await expect(store.recordSolve('u1', solve(1.5, [A]))).rejects.toThrow(RangeError);
    await expect(store.recordSolve('', solve(3, [A, B, C]))).rejects.toThrow(RangeError);
    expect(await redis.hGetAll('u:u1:puzzles')).toEqual({});
  });

  it('refuses to read a stored value with an unknown version', async () => {
    const { store, redis } = setup();
    await redis.hSet('u:u1:puzzles', { '7': JSON.stringify({ v: 2, state: 'solved' }) });
    await expect(store.playerView('u1', 7, 7)).rejects.toThrow(/u:u1:puzzles/);
  });
});

describe('results store: save lock (ADR-0012)', () => {
  const T0 = new Date('2026-12-10T08:00:00Z');

  function lockSetup() {
    let clock = T0;
    const redis = createMemoryRedis(() => clock);
    const waits: number[] = [];
    let tokens = 0;
    const store = createResultStore(redis, {
      now: () => clock,
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
      newToken: () => `token-${String(++tokens)}`,
    });
    return { redis, store, waits, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)) };
  }

  const holdFor = (ms: number) => ({ expiration: new Date(T0.getTime() + ms) });

  it('retries a lock held by another save, then throws SaveBusyError and writes nothing', async () => {
    const { redis, store, waits } = lockSetup();
    await redis.set('lock:u1:7', 'other-token', holdFor(60_000));
    await expect(store.recordSolve('u1', solve(3, [A, B, C]))).rejects.toBeInstanceOf(SaveBusyError);
    expect(waits).toHaveLength(4);
    [50, 100, 200, 400].forEach((base, i) => {
      expect(waits[i]).toBeGreaterThanOrEqual(base);
      expect(waits[i]).toBeLessThanOrEqual(base + 25);
    });
    expect(await redis.hGetAll('u:u1:puzzles')).toEqual({});
    expect(await redis.zCard('p:7:best')).toBe(0);
    expect(await redis.get('lock:u1:7')).toBe('other-token');
  });

  it('takes the lock when the holder lets go during the retries', async () => {
    const { redis } = lockSetup();
    await redis.set('lock:u1:7', 'other-token', holdFor(60_000));
    let sleeps = 0;
    const patient = createResultStore(redis, {
      now: () => T0,
      sleep: async () => {
        sleeps += 1;
        if (sleeps === 2) await redis.del('lock:u1:7');
      },
    });
    const outcome = await patient.recordSolve('u1', solve(3, [A, B, C]));
    expect(outcome.improved).toBe(true);
    expect(sleeps).toBe(2);
  });

  it('releases the lock after a save, and after a save that fails', async () => {
    const { redis, store } = lockSetup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    expect(await redis.get('lock:u1:7')).toBeUndefined();
    await redis.hSet('u:u1:puzzles', { '8': JSON.stringify({ v: 2, state: 'solved' }) });
    await expect(store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 8 }))).rejects.toThrow(/u:u1:puzzles/);
    expect(await redis.get('lock:u1:8')).toBeUndefined();
  });

  it('holds the lock with its own token while it writes', async () => {
    const { redis } = lockSetup();
    const seen: Array<string | undefined> = [];
    const spy = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === 'hSet') {
          return async (key: string, values: Record<string, string>) => {
            seen.push(await redis.get('lock:u1:7'));
            return target.hSet(key, values);
          };
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    const locked = createResultStore(spy, { now: () => T0, newToken: () => 'mine' });
    await locked.recordSolve('u1', solve(3, [A, B, C]));
    expect(seen).toEqual(['mine']);
  });

  it('claims the lock with set nx and an expiry 5 seconds ahead', async () => {
    const { redis } = lockSetup();
    const claims: Array<{ key: string; value: string; nx?: boolean; expiration?: Date }> = [];
    const spy = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === 'set') {
          return (key: string, value: string, options?: { nx?: boolean; expiration?: Date }) => {
            if (key.startsWith('lock:')) claims.push({ key, value, ...options });
            return target.set(key, value, options);
          };
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    await createResultStore(spy, { now: () => T0, newToken: () => 'mine' }).recordSolve('u1', solve(3, [A, B, C]));
    expect(claims).toEqual([
      { key: 'lock:u1:7', value: 'mine', nx: true, expiration: new Date(T0.getTime() + 5000) },
    ]);
  });

  it('does not remove a lock that now belongs to another save', async () => {
    const { redis } = lockSetup();
    const stealing = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === 'hSet') {
          return async (key: string, values: Record<string, string>) => {
            const added = await target.hSet(key, values);
            await target.set('lock:u1:7', 'someone-else', holdFor(60_000));
            return added;
          };
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    await createResultStore(stealing, { now: () => T0, newToken: () => 'mine' }).recordSolve('u1', solve(3, [A, B, C]));
    expect(await redis.get('lock:u1:7')).toBe('someone-else');
  });

  it('takes over a lock that has expired', async () => {
    const { redis, store, waits, advance } = lockSetup();
    await redis.set('lock:u1:7', 'crashed-save', holdFor(5000));
    advance(5001);
    const outcome = await store.recordSolve('u1', solve(3, [A, B, C]));
    expect(outcome.improved).toBe(true);
    expect(waits).toEqual([]);
    expect(await redis.get('lock:u1:7')).toBeUndefined();
  });

  it('does not block another player or another puzzle', async () => {
    const { redis, store } = lockSetup();
    await redis.set('lock:u1:7', 'other-token', holdFor(60_000));
    await store.recordSolve('u2', solve(3, [A, B, C]));
    await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 8 }));
    expect(await redis.zScore('p:7:best', 'u2')).toBe(3);
    expect(await redis.zScore('p:8:best', 'u1')).toBe(3);
  });

  it.each([
    ['the better save first', [solve(3, [A, B, C]), solve(4, [A, B, C, A])]],
    ['the worse save first', [solve(4, [A, B, C, A]), solve(3, [A, B, C])]],
  ])('AC-57, AC-58: two overlapping saves keep the better result when %s', async (_label, saves) => {
    const redis = createMemoryRedis();
    const store = createResultStore(redis, { sleep: () => new Promise((resolve) => setTimeout(resolve, 1)) });
    await Promise.all(saves.map((s) => store.recordSolve('u1', s)));
    expect((await store.playerView('u1', 7, 7)).best?.parts).toBe(3);
    expect(await redis.zScore('p:7:best', 'u1')).toBe(3);
  });

  it('the stats score never moves to a worse count', async () => {
    const { redis, store } = lockSetup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    await store.recordSolve('u1', solve(5, [A, A, A, A, A]));
    expect(await redis.zScore('p:7:best', 'u1')).toBe(3);
    await store.recordSolve('u1', solve(2, [A, B]));
    expect(await redis.zScore('p:7:best', 'u1')).toBe(2);
    await store.recordSolve('u1', solve(4, [A, B, C, A]));
    expect(await redis.zScore('p:7:best', 'u1')).toBe(2);
  });

  it('a save that does not improve puts a missing stats score right', async () => {
    const { redis, store } = lockSetup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    await redis.zRem('p:7:best', ['u1']);
    const outcome = await store.recordSolve('u1', solve(4, [A, B, C, A]));
    expect(outcome.improved).toBe(false);
    expect(await redis.zScore('p:7:best', 'u1')).toBe(3);
  });

  it('a save that does not improve puts a worse stats score right', async () => {
    const { redis, store } = lockSetup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    await redis.zAdd('p:7:best', { member: 'u1', score: 5 });
    await store.recordSolve('u1', solve(3, [A, B, C]));
    expect(await redis.zScore('p:7:best', 'u1')).toBe(3);
  });
});

describe('results store: preferences', () => {
  it('AC-27: tutorialDone is read back by playerView', async () => {
    const { store } = setup();
    await store.setPref('u1', { tutorialDone: true });
    expect((await store.playerView('u1', 7, 7)).tutorialDone).toBe(true);
    expect((await store.playerView('u2', 7, 7)).tutorialDone).toBe(false);
  });

  it('keeps the tutorial flag when the flair choice is saved, and reads the flair back', async () => {
    const { store } = setup();
    await store.setPref('u1', { tutorialDone: true });
    await store.setPref('u1', { flair: 'on' });
    const view = await store.playerView('u1', 7, 7);
    expect(view.tutorialDone).toBe(true);
    expect(view.flair).toBe('on');
  });

  it('AC-111, AC-112: stores flair choice and prevFlair and preserves or clears prevFlair on updates', async () => {
    const { store } = setup();
    await store.setPref('u1', { flair: 'on', prevFlair: 'Wizard' });
    expect(await store.playerView('u1', 7, 7)).toMatchObject({ flair: 'on', prevFlair: 'Wizard' });

    await store.setPref('u1', { flair: 'off' });
    expect(await store.playerView('u1', 7, 7)).toMatchObject({ flair: 'off', prevFlair: 'Wizard' });

    await store.setPref('u1', { flair: 'on', prevFlair: null });
    expect(await store.playerView('u1', 7, 7)).toMatchObject({ flair: 'on', prevFlair: null });
  });

  it('rejects an empty user id or unknown flair value in setPref', async () => {
    const { store } = setup();
    await expect(store.setPref('', { tutorialDone: true })).rejects.toThrow(RangeError);
    await expect(
      store.setPref('u1', { flair: 'invalid' as unknown as 'unset' }),
    ).rejects.toThrow(RangeError);
  });

  it('falls back to unset for an unrecognised stored flair', async () => {
    const { store, redis } = setup();
    await redis.hSet('u:u1:prefs', { flair: 'nonsense' });
    expect((await store.playerView('u1', 7, 7)).flair).toBe('unset');
  });
});

describe('results store: streaks (AC-74..78)', () => {
  it('AC-74, AC-75: consecutive on-day solves increment streak and missed days reset to 1', async () => {
    const { store, redis } = setup();
    const day1 = await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 1, onDay: true }));
    expect(day1).toMatchObject({ streak: 1, streakChanged: true, firstOnDay: true });
    expect(JSON.parse((await redis.get('u:u1:streak')) ?? 'null')).toEqual({
      v: 1,
      count: 1,
      lastOnDay: 1,
    });

    const day2 = await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 2, onDay: true }));
    expect(day2).toMatchObject({ streak: 2, streakChanged: true, firstOnDay: true });

    const day4 = await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 4, onDay: true }));
    expect(day4).toMatchObject({ streak: 1, streakChanged: true, firstOnDay: true });
  });

  it('AC-76: playerView returns 0 when lastOnDay is older than yesterday', async () => {
    const { store } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 4, onDay: true }));
    await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 5, onDay: true }));
    expect((await store.playerView('u1', 5, 5)).streak).toBe(2);
    expect((await store.playerView('u1', 6, 6)).streak).toBe(2);
    expect((await store.playerView('u1', 7, 7)).streak).toBe(0);
  });

  it('AC-77, AC-54: improving, resubmitting, or solving off-day leaves streak unchanged', async () => {
    const { store, redis } = setup();
    await store.recordSolve('u1', solve(4, [A, B, C, A], { puzzle: 5, onDay: true }));
    const improved = await store.recordSolve('u1', solve(2, [A, B], { puzzle: 5, onDay: true }));
    expect(improved).toMatchObject({
      improved: true,
      streak: 1,
      streakChanged: false,
      firstOnDay: false,
    });

    const archive = await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 2, onDay: false }));
    expect(archive).toMatchObject({
      improved: true,
      streak: 1,
      streakChanged: false,
      firstOnDay: false,
    });
    expect(JSON.parse((await redis.get('u:u1:streak')) ?? 'null')).toEqual({
      v: 1,
      count: 1,
      lastOnDay: 5,
    });
  });

  it('rejects a stored streak with an unknown version', async () => {
    const { store, redis } = setup();
    await redis.set('u:u1:streak', JSON.stringify({ v: 2, count: 1, lastOnDay: 7 }));
    await expect(store.playerView('u1', 7, 7)).rejects.toThrow(/u:u1:streak/);
  });
});

describe('results store: stats (AC-66, AC-87, AC-88, AC-90)', () => {
  it('AC-87: returns solvers and null percentage when fewer than 5 players have solved', async () => {
    const { store } = setup();
    expect(await store.stats(7, 3)).toEqual({ solvers: 0, atParPercent: null });
    await store.recordSolve('u1', solve(3, [A, B, C]));
    await store.recordSolve('u2', solve(2, [A, B]));
    await store.recordSolve('u3', solve(4, [A, B, C, A]));
    await store.recordSolve('u4', solve(5, [A, A, A, A, A]));
    expect(await store.stats(7, 3)).toEqual({ solvers: 4, atParPercent: null });
  });

  it('AC-87, AC-88: computes rounded at-or-under-Par percentage at 5+ solvers and updates when improved', async () => {
    const { store } = setup();
    await store.recordSolve('u1', solve(2, [A, B]));
    await store.recordSolve('u2', solve(3, [A, B, C]));
    await store.recordSolve('u3', solve(4, [A, B, C, A]));
    await store.recordSolve('u4', solve(4, [A, B, C, A]));
    await store.recordSolve('u5', solve(5, [A, A, A, A, A]));
    expect(await store.stats(7, 3)).toEqual({ solvers: 5, atParPercent: 40 });

    await store.recordSolve('u6', solve(4, [A, B, C, A]));
    expect(await store.stats(7, 3)).toEqual({ solvers: 6, atParPercent: 33 });

    // Improving u3 from 4 to 3 (Par) increases percentage from 2/6 (33%) to 3/6 (50%) with same N.
    await store.recordSolve('u3', solve(3, [A, B, C]));
    expect(await store.stats(7, 3)).toEqual({ solvers: 6, atParPercent: 50 });
  });

  it('AC-66, AC-90: revealed puzzles are never added to stats', async () => {
    const { store } = setup();
    for (const u of ['u1', 'u2', 'u3', 'u4', 'u5']) {
      await store.recordSolve(u, solve(3, [A, B, C]));
    }
    await store.recordReveal('u6', 7, true);
    expect(await store.stats(7, 3)).toEqual({ solvers: 5, atParPercent: 100 });
  });

  it('rejects non-positive puzzle or par in stats', async () => {
    const { store } = setup();
    await expect(store.stats(0, 3)).rejects.toThrow(RangeError);
    await expect(store.stats(7, 0)).rejects.toThrow(RangeError);
  });
});

describe('results store: post bindings (ADR-0010, AC-68)', () => {
  it('returns null for a post that was never bound', async () => {
    const { store } = setup();
    expect(await store.puzzleForPost('t3_none')).toBeNull();
  });

  it('returns the bound puzzle number', async () => {
    const { store, redis } = setup();
    await store.bindPost('t3_abc', 12);
    expect(await store.puzzleForPost('t3_abc')).toBe(12);
    expect(await redis.get('post:t3_abc')).toBe('12');
  });

  it('is write-once: a second bind keeps the first number, and repeating the same bind is a no-op', async () => {
    const { store } = setup();
    await store.bindPost('t3_abc', 12);
    await store.bindPost('t3_abc', 12);
    await store.bindPost('t3_abc', 13);
    expect(await store.puzzleForPost('t3_abc')).toBe(12);
  });

  it('never expires', async () => {
    let now = new Date('2026-12-10T00:00:00Z');
    const store = createResultStore(createMemoryRedis(() => now));
    await store.bindPost('t3_abc', 12);
    now = new Date('2036-12-10T00:00:00Z');
    expect(await store.puzzleForPost('t3_abc')).toBe(12);
  });

  it('rejects an empty post id or a puzzle number that is not a positive whole number', async () => {
    const { store } = setup();
    await expect(store.bindPost('', 12)).rejects.toThrow(RangeError);
    await expect(store.bindPost('t3_abc', 0)).rejects.toThrow(RangeError);
    await expect(store.bindPost('t3_abc', 1.5)).rejects.toThrow(RangeError);
    expect(await store.puzzleForPost('t3_abc')).toBeNull();
  });

  it('reports a stored binding that is not a puzzle number instead of guessing', async () => {
    const { store, redis } = setup();
    await redis.set('post:t3_bad', 'pending');
    await expect(store.puzzleForPost('t3_bad')).rejects.toThrow(/post:t3_bad/);
  });
});

describe('results store: reveal, share and user deletion', () => {
  it('AC-78, AC-90: recordReveal stores state revealed, resets streak on-day, and never adds to stats', async () => {
    const { store, redis } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 6, onDay: true }));
    expect((await store.playerView('u1', 6, 6)).streak).toBe(1);

    const outcome = await store.recordReveal('u1', 7, true);
    expect(outcome).toEqual({
      newlyRevealed: true,
      previousStreak: 1,
      streak: 0,
      streakChanged: true,
    });
    const view = await store.playerView('u1', 7, 7);
    expect(view.state).toBe('revealed');
    expect(view.best).toBeNull();
    expect(view.streak).toBe(0);
    expect(await redis.zScore('p:7:best', 'u1')).toBeUndefined();
    expect(JSON.parse((await redis.get('u:u1:streak')) ?? 'null')).toEqual({
      v: 1,
      count: 0,
      lastOnDay: 7,
    });

    const repeat = await store.recordReveal('u1', 7, true);
    expect(repeat).toEqual({
      newlyRevealed: false,
      previousStreak: 0,
      streak: 0,
      streakChanged: false,
    });
  });

  it('AC-78: off-day reveal stores revealed state without changing streak', async () => {
    const { store } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 6, onDay: true }));
    const outcome = await store.recordReveal('u1', 2, false);
    expect(outcome).toEqual({
      newlyRevealed: true,
      previousStreak: 1,
      streak: 1,
      streakChanged: false,
    });
    expect((await store.playerView('u1', 2, 6)).state).toBe('revealed');
    expect((await store.playerView('u1', 6, 6)).streak).toBe(1);
  });

  it('AC-90: a revealed puzzle cannot become solved and never enters stats', async () => {
    const { store, redis } = setup();
    await store.recordReveal('u1', 7, true);
    await expect(store.recordSolve('u1', solve(3, [A, B, C]))).rejects.toBeInstanceOf(RevealedError);
    expect((await store.playerView('u1', 7, 7)).state).toBe('revealed');
    expect(await redis.zScore('p:7:best', 'u1')).toBeUndefined();
  });

  it('recordReveal rejects an already solved puzzle with AlreadySolvedError and preserves state and streak', async () => {
    const { store, redis } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 7, onDay: true }));
    await expect(store.recordReveal('u1', 7, true)).rejects.toBeInstanceOf(AlreadySolvedError);
    const view = await store.playerView('u1', 7, 7);
    expect(view.state).toBe('solved');
    expect(view.best).toEqual({ parts: 3, placements: [A, B, C] });
    expect(view.streak).toBe(1);
    expect(await redis.zScore('p:7:best', 'u1')).toBe(3);
  });

  it('ADR-0012: recordReveal and markShared use the save lock lock:{userId}:{n}', async () => {
    const redis = createMemoryRedis();
    const store = createResultStore(redis, { sleep: () => Promise.resolve() });
    await redis.set('lock:u1:7', 'other', { expiration: new Date(Date.now() + 60_000) });
    await expect(store.recordReveal('u1', 7, true)).rejects.toBeInstanceOf(SaveBusyError);
    await expect(store.markShared('u1', 7, 3)).rejects.toBeInstanceOf(SaveBusyError);
  });

  it('markShared stores sharedParts without overwriting a better concurrent solve', async () => {
    const redis = createMemoryRedis();
    let releaseGet: (() => void) | undefined;
    let blockNextHGet = false;
    const gated = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === 'hGet') {
          return async (key: string, field: string) => {
            const result = await target.hGet(key, field);
            if (blockNextHGet) {
              blockNextHGet = false;
              await new Promise<void>((resolve) => {
                releaseGet = resolve;
              });
            }
            return result;
          };
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    const store = createResultStore(gated, { sleep: () => new Promise((resolve) => setTimeout(resolve, 1)) });

    await store.recordSolve('u1', solve(4, [A, B, C, A]));
    blockNextHGet = true;
    const shareOp = store.markShared('u1', 7, 4);
    while (!releaseGet) await new Promise((resolve) => setTimeout(resolve, 0));
    const improveOp = store.recordSolve('u1', solve(2, [A, B]));
    releaseGet();
    await Promise.all([shareOp, improveOp]);

    const view = await store.playerView('u1', 7, 7);
    expect(view.best).toEqual({ parts: 2, placements: [A, B] });
    expect(view.sharedParts).toBe(4);
  });

  it('markShared is a no-op when the puzzle is unsolved or revealed', async () => {
    const { store } = setup();
    await store.markShared('u1', 7, 3);
    expect((await store.playerView('u1', 7, 7)).sharedParts).toBeNull();
    await store.recordReveal('u1', 7, false);
    await store.markShared('u1', 7, 3);
    expect((await store.playerView('u1', 7, 7)).sharedParts).toBeNull();
  });

  it('rejects invalid inputs for recordReveal, markShared and deleteUser', async () => {
    const { store } = setup();
    await expect(store.recordReveal('', 7, true)).rejects.toThrow(RangeError);
    await expect(store.recordReveal('u1', 0, true)).rejects.toThrow(RangeError);
    await expect(store.markShared('', 7, 3)).rejects.toThrow(RangeError);
    await expect(store.markShared('u1', 7, 0)).rejects.toThrow(RangeError);
    await expect(store.deleteUser('')).rejects.toThrow(RangeError);
  });

  it('deleteUser removes the user from every p:{n}:best and deletes the three u: keys', async () => {
    const { store, redis } = setup();
    await store.setPref('u1', { tutorialDone: true });
    await store.setPref('u1', { flair: 'on', prevFlair: 'Wizard' });
    await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 6, onDay: true }));
    await store.recordSolve('u1', solve(2, [A, B], { puzzle: 7, onDay: true }));
    await store.recordReveal('u1', 8, false);
    await store.recordSolve('u2', solve(3, [A, B, C], { puzzle: 7, onDay: true }));

    await store.deleteUser('u1');

    expect(await redis.hGetAll('u:u1:puzzles')).toEqual({});
    expect(await redis.get('u:u1:streak')).toBeUndefined();
    expect(await redis.hGetAll('u:u1:prefs')).toEqual({});
    expect(await redis.zScore('p:6:best', 'u1')).toBeUndefined();
    expect(await redis.zScore('p:7:best', 'u1')).toBeUndefined();
    expect(await redis.zScore('p:7:best', 'u2')).toBe(3);
    expect(await store.playerView('u1', 7, 7)).toEqual({
      state: 'new',
      best: null,
      revealedSolution: null,
      sharedParts: null,
      streak: 0,
      tutorialDone: false,
      flair: 'unset',
      prevFlair: null,
    });
  });

  it('ADR-0012: deleteUser racing a concurrent save never resurrects deleted user data', async () => {
    const redis = createMemoryRedis();
    let releasePause: (() => void) | undefined;
    let pauseNextHGet = false;
    const paused = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === 'hGet') {
          return async (key: string, field: string) => {
            const value = await target.hGet(key, field);
            if (pauseNextHGet) {
              pauseNextHGet = false;
              await new Promise<void>((resolve) => {
                releasePause = resolve;
              });
            }
            return value;
          };
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    const store = createResultStore(paused, { sleep: () => new Promise((resolve) => setTimeout(resolve, 1)) });

    pauseNextHGet = true;
    const savePromise = store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 7, onDay: true }));
    while (!releasePause) await new Promise((resolve) => setTimeout(resolve, 0));
    const deletePromise = store.deleteUser('u1');
    releasePause();
    await Promise.all([savePromise, deletePromise]);

    expect(await redis.hGetAll('u:u1:puzzles')).toEqual({});
    expect(await redis.get('u:u1:streak')).toBeUndefined();
    expect(await redis.hGetAll('u:u1:prefs')).toEqual({});
    expect(await redis.zScore('p:7:best', 'u1')).toBeUndefined();
  });

  it('ADR-0012: deleteUser across stores waits for a held puzzle save lock before deleting', async () => {
    const redis = createMemoryRedis();
    const sleep = () => new Promise<void>((resolve) => setTimeout(resolve, 1));
    const storeA = createResultStore(redis, { sleep });
    const storeB = createResultStore(redis, { sleep });

    await storeA.recordSolve('u1', solve(4, [A, B, C, A], { puzzle: 7, onDay: true }));

    let releaseA: (() => void) | undefined;
    let pauseNextZScore = false;
    const gatedA = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === 'zScore') {
          return async (key: string, member: string) => {
            const score = await target.zScore(key, member);
            if (pauseNextZScore) {
              pauseNextZScore = false;
              await new Promise<void>((resolve) => {
                releaseA = resolve;
              });
            }
            return score;
          };
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    const slowStoreA = createResultStore(gatedA, { sleep });

    pauseNextZScore = true;
    const saveA = slowStoreA.recordSolve('u1', solve(2, [A, B], { puzzle: 7, onDay: true }));
    while (!releaseA) await new Promise((resolve) => setTimeout(resolve, 0));
    const deleteB = storeB.deleteUser('u1');
    releaseA();
    await Promise.all([saveA, deleteB]);

    expect(await redis.hGetAll('u:u1:puzzles')).toEqual({});
    expect(await redis.get('u:u1:streak')).toBeUndefined();
    expect(await redis.zScore('p:7:best', 'u1')).toBeUndefined();
  });

  it('ADR-0012: deleteUser leaves user data untouched if a puzzle lock stays busy', async () => {
    const redis = createMemoryRedis();
    const store = createResultStore(redis, { sleep: () => Promise.resolve() });
    await store.recordSolve('u1', solve(3, [A, B, C], { puzzle: 7, onDay: true }));
    await redis.set('lock:u1:7', 'other', { expiration: new Date(Date.now() + 60_000) });

    await expect(store.deleteUser('u1')).rejects.toBeInstanceOf(SaveBusyError);
    expect((await store.playerView('u1', 7, 7)).state).toBe('solved');
    expect(await redis.zScore('p:7:best', 'u1')).toBe(3);
  });
});

describe('memory redis', () => {
  it('expires a string key at its expiration time and honours nx', async () => {
    let now = new Date('2026-12-10T00:00:00Z');
    const redis = createMemoryRedis(() => now);
    const expiration = new Date('2026-12-10T00:05:00Z');
    await redis.set('daily:1', 'pending', { nx: true, expiration });
    await redis.set('daily:1', 'other', { nx: true });
    expect(await redis.get('daily:1')).toBe('pending');
    now = new Date('2026-12-10T00:05:00Z');
    expect(await redis.get('daily:1')).toBeUndefined();
    await redis.set('daily:1', 'post', { nx: true });
    expect(await redis.get('daily:1')).toBe('post');
  });

  it('answers sorted-set range queries by score', async () => {
    const redis = createMemoryRedis();
    await redis.zAdd('z', { member: 'a', score: 4 }, { member: 'b', score: 2 }, { member: 'c', score: 3 });
    expect(await redis.zRange('z', '-inf', 3, { by: 'score' })).toEqual([
      { member: 'b', score: 2 },
      { member: 'c', score: 3 },
    ]);
    expect(await redis.zRange('z', '(2', '+inf', { by: 'score' })).toEqual([
      { member: 'c', score: 3 },
      { member: 'a', score: 4 },
    ]);
    expect(await redis.zRem('z', ['b', 'missing'])).toBe(1);
    expect(await redis.zCard('z')).toBe(2);
  });

  it('removes hash fields and rejects a key used as two types', async () => {
    const redis = createMemoryRedis();
    await redis.hSet('h', { a: '1', b: '2' });
    expect(await redis.hDel('h', ['a', 'x'])).toBe(1);
    expect(await redis.hGetAll('h')).toEqual({ b: '2' });
    await expect(redis.get('h')).rejects.toThrow(/WRONGTYPE/);
  });
});
