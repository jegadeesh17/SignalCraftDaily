import { describe, expect, it } from 'vitest';
import type { Placement } from '../../shared/engine';
import { createMemoryRedis } from './memory-redis';
import { nextBest } from './progress';
import { createResultStore, SaveBusyError, type VerifiedSolve } from './results';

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
            claims.push({ key, value, ...options });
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

  it('falls back to unset for an unrecognised stored flair', async () => {
    const { store, redis } = setup();
    await redis.hSet('u:u1:prefs', { flair: 'nonsense' });
    expect((await store.playerView('u1', 7, 7)).flair).toBe('unset');
  });
});

describe('results store: stats (M1 stub)', () => {
  it('counts solvers and has no at-Par percentage yet', async () => {
    const { store } = setup();
    expect(await store.stats(7, 3)).toEqual({ solvers: 0, atParPercent: null });
    await store.recordSolve('u1', solve(3, [A, B, C]));
    await store.recordSolve('u2', solve(2, [A, B]));
    expect(await store.stats(7, 3)).toEqual({ solvers: 2, atParPercent: null });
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

describe('results store: deferred operations have safe defaults', () => {
  it('recordReveal, markShared and deleteUser resolve without changing a stored solve', async () => {
    const { store } = setup();
    await store.recordSolve('u1', solve(3, [A, B, C]));
    await store.recordReveal('u1', 7, true);
    await store.markShared('u1', 7, 3);
    await store.deleteUser('u1');
    expect((await store.playerView('u1', 7, 7)).state).toBe('solved');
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
