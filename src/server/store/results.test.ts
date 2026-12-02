import { describe, expect, it } from 'vitest';
import type { Placement } from '../../shared/engine';
import { createMemoryRedis } from './memory-redis';
import { nextBest } from './progress';
import { createResultStore, type VerifiedSolve } from './results';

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
