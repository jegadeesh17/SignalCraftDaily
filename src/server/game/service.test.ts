import { describe, expect, it, vi } from 'vitest';
import type {
  FlairResponse,
  GameResponse,
  RevealResponse,
  ShareResponse,
  SolveResponse,
  SplashResponse,
} from '../../shared/api';
import type { Placement } from '../../shared/engine';
import { getPuzzle } from '../../shared/puzzles/library';
import { buildShareText } from '../../shared/share';
import { createFakeReddit } from '../platform/fake-reddit';
import type { RequestCtx } from '../platform/context';
import { createMemoryRedis } from '../store/memory-redis';
import type { RedisLike } from '../store/redis-like';
import { createResultStore, SaveBusyError } from '../store/results';
import { ApiError } from './errors';
import { createGameService } from './service';

const LAUNCH = '2026-12-08';
const DAY_ONE = new Date('2026-12-08T10:00:00Z');
const DAY_THREE = new Date('2026-12-10T00:00:01Z');
const POST = 't3_post1';

const puzzle = getPuzzle(1);
if (!puzzle) throw new Error('puzzle 1 missing from the library');
const PAR_SOLUTION: Placement[] = [...puzzle.solution];
/** A solving board that spends one part more than Par (a bend nothing touches). */
const ABOVE_PAR: Placement[] = [...PAR_SOLUTION, { row: 0, col: 5, part: 'bend', orientation: 0 }];

function ctx(over: Partial<RequestCtx> = {}): RequestCtx {
  return { userId: 'u1', username: 'ada', postId: POST, subredditName: 'sub', ...over };
}

async function setup(now: Date = DAY_ONE) {
  const { redis, reads } = trackRedisReads(createMemoryRedis());
  const store = createResultStore(redis);
  const reddit = createFakeReddit();
  let current = now;
  const service = createGameService({ store, reddit, clock: () => current, launch: LAUNCH });
  await store.bindPost(POST, 1);
  return { store, reddit, service, reads, setNow: (d: Date) => (current = d) };
}

function trackRedisReads(inner: RedisLike): { redis: RedisLike; reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    redis: {
      ...inner,
      get: (key) => (reads.push(key), inner.get(key)),
      hGet: (key, field) => (reads.push(key), inner.hGet(key, field)),
      hGetAll: (key) => (reads.push(key), inner.hGetAll(key)),
      zScore: (key, member) => (reads.push(key), inner.zScore(key, member)),
      zCard: (key) => (reads.push(key), inner.zCard(key)),
      zRange: (key, min, max, options) => (reads.push(key), inner.zRange(key, min, max, options)),
    },
  };
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('expected the call to reject');
}

function keysAtAnyDepth(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((item) => keysAtAnyDepth(item, found));
  else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      found.push(key);
      keysAtAnyDepth(item, found);
    }
  }
  return found;
}

describe('ApiError', () => {
  it('carries the code, status and issues', () => {
    const error = new ApiError('invalid-placements', 422, [{ index: 0, code: 'not-empty-cell' }]);
    expect(error).toBeInstanceOf(Error);
    expect([error.code, error.status]).toEqual(['invalid-placements', 422]);
    expect(error.issues).toEqual([{ index: 0, code: 'not-empty-cell' }]);
    expect(error.message).not.toBe('');
  });
});

describe('game', () => {
  it('AC-18: returns the public puzzle with no solution key at any depth', async () => {
    const { service } = await setup();
    const res = await service.game(ctx());
    expect(res.puzzle.number).toBe(1);
    expect(res.puzzle.par).toBe(puzzle.par);
    expect(keysAtAnyDepth(JSON.parse(JSON.stringify(res)))).not.toContain('solution');
  });

  it('returns a logged-out response with player null and read-only stats', async () => {
    const { service, store } = await setup();
    const res = await service.game(ctx({ userId: undefined, username: undefined }));
    expect(res.player).toBeNull();
    expect(res.stats).toEqual({ solvers: 0, atParPercent: null });
    expect(await store.playerView('u1', 1, 1)).toMatchObject({ state: 'new' });
  });

  it('gives the server clock, the next puzzle time and the archive flag', async () => {
    const { service, setNow } = await setup();
    const today = await service.game(ctx());
    expect(today.isArchive).toBe(false);
    expect(today.serverNow).toBe(DAY_ONE.toISOString());
    expect(today.nextPuzzleAt).toBe('2026-12-09T00:00:00.000Z');
    setNow(DAY_THREE);
    expect((await service.game(ctx())).isArchive).toBe(true);
  });

  it('shows a new player with the tutorial flag from the store', async () => {
    const { service } = await setup();
    const res = await service.game(ctx());
    expect(res.player).toMatchObject({
      username: 'ada',
      state: 'new',
      best: null,
      revealedSolution: null,
      tutorialDone: false,
      flair: 'unset',
      flairPrompt: null,
      sharedParts: null,
    });
  });

  it('404 unbound-post when the post has no binding or the request has no post', async () => {
    const { service } = await setup();
    const unknown = await rejection(service.game(ctx({ postId: 't3_other' })));
    expect([unknown.code, unknown.status]).toEqual(['unbound-post', 404]);
    const none = await rejection(service.game(ctx({ postId: undefined })));
    expect([none.code, none.status]).toEqual(['unbound-post', 404]);
  });

  it('404 unbound-post when the bound puzzle is not in the library', async () => {
    const { service, store } = await setup();
    await store.bindPost('t3_far', 999);
    const error = await rejection(service.game(ctx({ postId: 't3_far' })));
    expect(error.code).toBe('unbound-post');
  });

  it('AC-18, AC-60: a returning solver gets state solved with the best, rank, and no solution leak', async () => {
    const { service } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    const res: GameResponse = await service.game(ctx());
    expect(res.player?.state).toBe('solved');
    expect(res.player?.best).toEqual({ parts: puzzle.par, rank: 'par', placements: PAR_SOLUTION });
    expect(res.player?.revealedSolution).toBeNull();
    expect(keysAtAnyDepth(JSON.parse(JSON.stringify(res)))).not.toContain('solution');
  });

  it('AC-62: game() for a revealer returns state revealed with revealedSolution and no best', async () => {
    const { service } = await setup();
    await service.reveal(ctx(), { puzzle: 1 });
    const res: GameResponse = await service.game(ctx());
    expect(res.player?.state).toBe('revealed');
    expect(res.player?.revealedSolution).toEqual(PAR_SOLUTION);
    expect(res.player?.best).toBeNull();
  });

  it('AC-48, AC-73: game() reports stats, shown streak, and isArchive on past puzzles', async () => {
    const { service, store, setNow } = await setup();
    const p2 = getPuzzle(2);
    if (!p2) throw new Error('puzzle 2 missing from the library');
    await store.bindPost('t3_post2', 2);

    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    setNow(new Date('2026-12-09T10:00:00Z'));
    await service.solve(ctx({ postId: 't3_post2' }), { puzzle: 2, placements: [...p2.solution] });

    const archiveGame = await service.game(ctx({ postId: POST }));
    expect(archiveGame.isArchive).toBe(true);
    expect(archiveGame.stats).toEqual({ solvers: 1, atParPercent: null });
    expect(archiveGame.player?.streak).toBe(2);

    // Missing day 3 drops the shown streak to 0.
    setNow(new Date('2026-12-11T10:00:00Z'));
    const staleGame = await service.game(ctx({ postId: POST }));
    expect(staleGame.player?.streak).toBe(0);
  });

  it('AC-63: a returning solver is unaffected by a logged-out view of the same post', async () => {
    const { service } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    const out = await service.game(ctx({ userId: undefined, username: undefined }));
    expect(out.player).toBeNull();
  });
});

describe('splash', () => {
  it('AC-18: has the puzzle pick and no solution key at any depth', async () => {
    const { service } = await setup();
    const res: SplashResponse = await service.splash(ctx());
    expect(res.puzzle).toEqual({
      number: 1,
      par: puzzle.par,
      difficulty: puzzle.difficulty,
      rows: [...puzzle.rows],
    });
    expect(res.isArchive).toBe(false);
    expect(res.solvers).toBe(0);
    expect(res.player).toEqual({ streak: 0 });
    expect(res.me).toBeNull();
    expect(keysAtAnyDepth(JSON.parse(JSON.stringify(res)))).not.toContain('solution');
  });

  it('flags an archive post', async () => {
    const { service } = await setup(DAY_THREE);
    expect((await service.splash(ctx())).isArchive).toBe(true);
  });

  it('AC-20: solvers reports the puzzle solver count from stats', async () => {
    const { service } = await setup();
    expect((await service.splash(ctx())).solvers).toBe(0);
    await service.solve(ctx({ userId: 'u1' }), { puzzle: 1, placements: PAR_SOLUTION });
    await service.solve(ctx({ userId: 'u1' }), { puzzle: 1, placements: ABOVE_PAR });
    await service.solve(ctx({ userId: 'u2' }), { puzzle: 1, placements: PAR_SOLUTION });
    expect((await service.splash(ctx({ userId: 'u3' }))).solvers).toBe(2);
  });

  it('AC-21: shows me with rank and best parts once solved, and never for a logged-out viewer', async () => {
    const { service } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });
    expect((await service.splash(ctx())).me).toEqual({ rank: 'solved', bestParts: puzzle.par + 1 });
    const out = await service.splash(ctx({ userId: undefined, username: undefined }));
    expect(out.me).toBeNull();
  });

  it('AC-113: shows the current streak, including on an archive post, and 0 after a missed day', async () => {
    const { service, store, setNow } = await setup();
    for (let day = 1; day <= 4; day += 1) {
      const p = getPuzzle(day);
      if (!p) throw new Error(`puzzle ${String(day)} missing from the library`);
      const postId = `t3_post${String(day)}`;
      await store.bindPost(postId, day);
      setNow(new Date(Date.UTC(2026, 11, 7 + day, 10, 0, 0)));
      await service.solve(ctx({ postId }), { puzzle: day, placements: [...p.solution] });
    }
    await store.bindPost('t3_post5', 5);
    setNow(new Date('2026-12-12T10:00:00Z'));

    const todaySplash = await service.splash(ctx({ postId: 't3_post5' }));
    expect(todaySplash.isArchive).toBe(false);
    expect(todaySplash.player).toEqual({ streak: 4 });
    expect(todaySplash.me).toBeNull();

    const archiveSplash = await service.splash(ctx({ postId: POST }));
    expect(archiveSplash.isArchive).toBe(true);
    expect(archiveSplash.player).toEqual({ streak: 4 });
    expect(archiveSplash.me).toEqual({ rank: 'par', bestParts: puzzle.par });

    // Missing day 5 drops the shown streak to 0 on both today's post and the archive post.
    setNow(new Date('2026-12-13T10:00:00Z'));
    expect((await service.splash(ctx({ postId: 't3_post5' }))).player).toEqual({ streak: 0 });
    const staleArchive = await service.splash(ctx({ postId: POST }));
    expect(staleArchive.player).toEqual({ streak: 0 });
    expect(staleArchive.me).toEqual({ rank: 'par', bestParts: puzzle.par });
  });

  it('AC-114: when userId is absent, returns player null, me null and reads no u: keys', async () => {
    const { service, reads } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });

    for (const missingUserId of [undefined, null as unknown as string, '']) {
      reads.length = 0;
      const out = await service.splash(ctx({ userId: missingUserId, username: undefined }));
      expect(out.player).toBeNull();
      expect(out.me).toBeNull();
      expect(out.solvers).toBe(1);
      expect(reads.filter((key) => key.startsWith('u:'))).toEqual([]);
    }
  });

  it('404 unbound-post for an unbound post', async () => {
    const { service } = await setup();
    const error = await rejection(service.splash(ctx({ postId: 't3_other' })));
    expect([error.code, error.status]).toEqual(['unbound-post', 404]);
  });
});

describe('solve', () => {
  it('AC-48, AC-50: replays on the server, counts the parts and stores the best with streak and stats', async () => {
    const { service, store } = await setup();
    const res: SolveResponse = await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    expect(res).toEqual({
      improved: true,
      best: { parts: puzzle.par, rank: 'par', placements: PAR_SOLUTION },
      streak: 1,
      stats: { solvers: 1, atParPercent: null },
      flairPrompt: { currentFlair: null },
    });
    const view = await store.playerView('u1', 1, 1);
    expect(view.state).toBe('solved');
    expect(view.best).toEqual({ parts: puzzle.par, placements: PAR_SOLUTION });
  });

  it('AC-50: the store holds no rank, the response carries one derived from Par', async () => {
    const { service, store } = await setup();
    const res = await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });
    expect(res.best.rank).toBe('solved');
    expect(res.best.parts).toBe(puzzle.par + 1);
    expect((await store.playerView('u1', 1, 1)).best).not.toHaveProperty('rank');
  });

  it('AC-51: unsolved placements throw 422 not-solved and store nothing', async () => {
    const { service, store } = await setup();
    const error = await rejection(service.solve(ctx(), { puzzle: 1, placements: [] }));
    expect([error.code, error.status]).toEqual(['not-solved', 422]);
    expect((await store.playerView('u1', 1, 1)).state).toBe('new');
    expect(await store.stats(1, puzzle.par)).toMatchObject({ solvers: 0 });
  });

  it('AC-51: invalid placements throw 422 invalid-placements with issues and store nothing', async () => {
    const { service, store } = await setup();
    const blocked: Placement = { row: 0, col: 3, part: 'bend', orientation: 0 }; // '#' in puzzle 1
    const error = await rejection(service.solve(ctx(), { puzzle: 1, placements: [blocked] }));
    expect([error.code, error.status]).toEqual(['invalid-placements', 422]);
    expect(error.issues).toHaveLength(1);
    expect(error.issues?.[0]?.index).toBe(0);
    expect((await store.playerView('u1', 1, 1)).state).toBe('new');
  });

  it('AC-51: a part the tray does not hold is invalid', async () => {
    const { service } = await setup();
    const tooMany = [...PAR_SOLUTION, ...PAR_SOLUTION];
    const error = await rejection(service.solve(ctx(), { puzzle: 1, placements: tooMany }));
    expect(error.code).toBe('invalid-placements');
  });

  it('AC-54: a double submit changes nothing the second time', async () => {
    const { service, store } = await setup();
    const first = await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    const second = await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    expect(first.improved).toBe(true);
    expect(second.improved).toBe(false);
    expect(second.best).toEqual(first.best);
    expect(await store.stats(1, puzzle.par)).toMatchObject({ solvers: 1 });
  });

  it('AC-55: a puzzle number other than the post is rejected 400 wrong-puzzle, storing nothing', async () => {
    const { service, store } = await setup();
    const error = await rejection(service.solve(ctx(), { puzzle: 2, placements: PAR_SOLUTION }));
    expect([error.code, error.status]).toEqual(['wrong-puzzle', 400]);
    expect((await store.playerView('u1', 1, 1)).state).toBe('new');
  });

  it('AC-57: a better solve replaces the best and updates stats', async () => {
    const { service } = await setup();
    for (const userId of ['u2', 'u3', 'u4', 'u5']) {
      await service.solve(ctx({ userId }), { puzzle: 1, placements: ABOVE_PAR });
    }
    const first = await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });
    expect(first.stats).toEqual({ solvers: 5, atParPercent: 0 });

    const improved = await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    expect(improved.improved).toBe(true);
    expect(improved.best).toMatchObject({ parts: puzzle.par, rank: 'par' });
    expect(improved.stats).toEqual({ solvers: 5, atParPercent: 20 });
    expect((await service.game(ctx())).player?.best?.parts).toBe(puzzle.par);
    expect((await service.game(ctx())).stats).toEqual({ solvers: 5, atParPercent: 20 });
  });

  it('AC-58, AC-59: a worse or equal solve keeps the best', async () => {
    const { service } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    const res = await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });
    expect(res.improved).toBe(false);
    expect(res.best).toEqual({ parts: puzzle.par, rank: 'par', placements: PAR_SOLUTION });
    expect((await service.game(ctx())).player?.best?.parts).toBe(puzzle.par);
  });

  it('ADR-0012: a save that cannot take the lock is answered 503 server-error and stores nothing', async () => {
    const redis = createMemoryRedis();
    const store = createResultStore(redis, { sleep: () => Promise.resolve() });
    await store.bindPost(POST, 1);
    const service = createGameService({ store, reddit: createFakeReddit(), clock: () => DAY_ONE, launch: LAUNCH });
    await redis.set('lock:u1:1', 'another-save', { expiration: new Date(DAY_ONE.getTime() + 3_600_000) });
    const error = await rejection(service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION }));
    expect([error.code, error.status]).toEqual(['server-error', 503]);
    expect(await redis.hGetAll('u:u1:puzzles')).toEqual({});
    expect(await redis.zCard('p:1:best')).toBe(0);
  });

  it('ADR-0012: an error other than a busy lock is not turned into a 503', async () => {
    const { service, store } = await setup();
    store.recordSolve = () => Promise.reject(new RangeError('boom'));
    await expect(service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION })).rejects.toThrow(RangeError);
  });

  it('ADR-0012: SaveBusyError is the error the store throws for a busy lock', () => {
    expect(new SaveBusyError('u1', 1)).toBeInstanceOf(Error);
  });

  it('AC-63: a logged-out solve is rejected 401 and stores nothing', async () => {
    const { service, store } = await setup();
    const error = await rejection(
      service.solve(ctx({ userId: undefined, username: undefined }), {
        puzzle: 1,
        placements: PAR_SOLUTION,
      })
    );
    expect([error.code, error.status]).toEqual(['logged-out', 401]);
    expect(await store.stats(1, puzzle.par)).toMatchObject({ solvers: 0 });
  });

  it('404 unbound-post for a solve on an unbound post', async () => {
    const { service } = await setup();
    const error = await rejection(
      service.solve(ctx({ postId: 't3_other' }), { puzzle: 1, placements: PAR_SOLUTION })
    );
    expect([error.code, error.status]).toEqual(['unbound-post', 404]);
  });

  it('AC-79: decides on-day from the clock at receipt straddling 00:00 UTC', async () => {
    const store = createResultStore(createMemoryRedis());
    const onDay: boolean[] = [];
    const recordSolve = store.recordSolve.bind(store);
    store.recordSolve = async (userId, solve) => {
      onDay.push(solve.onDay);
      return recordSolve(userId, solve);
    };
    await store.bindPost(POST, 1);
    let now = new Date('2026-12-08T23:59:59.999Z');
    const service = createGameService({
      store,
      reddit: createFakeReddit(),
      clock: () => now,
      launch: LAUNCH,
    });
    const beforeMidnight = await service.solve(ctx({ userId: 'a' }), { puzzle: 1, placements: PAR_SOLUTION });
    now = new Date('2026-12-09T00:00:00.000Z');
    const atMidnight = await service.solve(ctx({ userId: 'b' }), { puzzle: 1, placements: PAR_SOLUTION });
    expect(onDay).toEqual([true, false]);
    expect(beforeMidnight.streak).toBe(1);
    expect(atMidnight.streak).toBe(0);
  });

  it('AC-74, AC-75, AC-77: streaks start at 1, increment on consecutive on-day solves, and ignore off-day or improve solves', async () => {
    const { service, store, setNow } = await setup();
    const p2 = getPuzzle(2);
    const p3 = getPuzzle(3);
    const p4 = getPuzzle(4);
    if (!p2 || !p3 || !p4) throw new Error('puzzles 2..4 missing from the library');
    await store.bindPost('t3_post2', 2);
    await store.bindPost('t3_post3', 3);
    await store.bindPost('t3_post4', 4);

    // AC-75: first on-day solve with no prior day sets streak to 1.
    const day1 = await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });
    expect(day1.streak).toBe(1);

    // AC-77: improve on the same puzzle leaves streak unchanged.
    const day1Improve = await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    expect(day1Improve.streak).toBe(1);

    // AC-74: consecutive on-day solve increments streak.
    setNow(new Date('2026-12-09T10:00:00Z'));
    const day2 = await service.solve(ctx({ postId: 't3_post2' }), { puzzle: 2, placements: [...p2.solution] });
    expect(day2.streak).toBe(2);

    setNow(new Date('2026-12-10T10:00:00Z'));
    const day3 = await service.solve(ctx({ postId: 't3_post3' }), { puzzle: 3, placements: [...p3.solution] });
    expect(day3.streak).toBe(3);

    // AC-77: solving a puzzle outside its UTC date leaves streak unchanged.
    const offDay = await service.solve(ctx({ postId: 't3_post4' }), { puzzle: 4, placements: [...p4.solution] });
    expect(offDay.streak).toBe(3);

    // Missing day 4 (2026-12-11), then solving an archive puzzle on day 5 returns shown streak 0.
    setNow(new Date('2026-12-12T10:00:00Z'));
    const p5 = getPuzzle(5);
    const p6 = getPuzzle(6);
    if (!p5 || !p6) throw new Error('puzzles 5..6 missing from the library');
    await store.bindPost('t3_post5', 5);
    await store.bindPost('t3_post6', 6);
    const lateArchive = await service.solve(ctx({ postId: 't3_post6' }), {
      puzzle: 6,
      placements: [...p6.solution],
    });
    expect(lateArchive.streak).toBe(0);

    // AC-75: solving puzzle 5 on day 5 after missing day 4 resets streak to 1.
    const day5 = await service.solve(ctx({ postId: 't3_post5' }), { puzzle: 5, placements: [...p5.solution] });
    expect(day5.streak).toBe(1);
  });

  it('AC-90: solving a revealed puzzle throws 409 revealed and stores no solve or stats', async () => {
    const { service, store } = await setup();
    await service.reveal(ctx(), { puzzle: 1 });
    const error = await rejection(service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION }));
    expect([error.code, error.status]).toEqual(['revealed', 409]);
    expect(await store.stats(1, puzzle.par)).toEqual({ solvers: 0, atParPercent: null });
    expect((await service.game(ctx())).player?.state).toBe('revealed');
  });
});

describe('reveal', () => {
  it('AC-89, AC-90: reveals without any run record, returns solution, and sets state to revealed without stats', async () => {
    const { service, store } = await setup();
    const res: RevealResponse = await service.reveal(ctx(), { puzzle: 1 });
    expect(res).toEqual({ solution: PAR_SOLUTION, streak: 0 });
    expect(await store.stats(1, puzzle.par)).toEqual({ solvers: 0, atParPercent: null });
    const view = await store.playerView('u1', 1, 1);
    expect(view.state).toBe('revealed');
  });

  it('AC-78: an on-day reveal resets streak to 0; an off-day reveal leaves streak unchanged', async () => {
    const { service, store, setNow } = await setup();
    const p2 = getPuzzle(2);
    const p3 = getPuzzle(3);
    if (!p2 || !p3) throw new Error('puzzles 2..3 missing from the library');
    await store.bindPost('t3_post2', 2);
    await store.bindPost('t3_post3', 3);

    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    setNow(new Date('2026-12-09T10:00:00Z'));
    await service.solve(ctx({ postId: 't3_post2' }), { puzzle: 2, placements: [...p2.solution] });

    // Off-day reveal on puzzle 3 while today is day 2 keeps streak at 2.
    const offDayReveal = await service.reveal(ctx({ postId: 't3_post3' }), { puzzle: 3 });
    expect(offDayReveal.streak).toBe(2);

    // On-day reveal on puzzle 3 on day 3 resets streak to 0.
    setNow(new Date('2026-12-10T10:00:00Z'));
    const onDayReveal = await service.reveal(ctx({ postId: 't3_post3' }), { puzzle: 3 });
    expect(onDayReveal.streak).toBe(0);
    expect((await service.game(ctx({ postId: 't3_post3' }))).player?.streak).toBe(0);
  });

  it('401 logged-out when there is no user', async () => {
    const { service } = await setup();
    const error = await rejection(service.reveal(ctx({ userId: undefined, username: undefined }), { puzzle: 1 }));
    expect([error.code, error.status]).toEqual(['logged-out', 401]);
  });

  it('400 wrong-puzzle when puzzle does not match the post', async () => {
    const { service } = await setup();
    const error = await rejection(service.reveal(ctx(), { puzzle: 2 }));
    expect([error.code, error.status]).toEqual(['wrong-puzzle', 400]);
  });

  it('404 unbound-post when the post has no binding', async () => {
    const { service } = await setup();
    const error = await rejection(service.reveal(ctx({ postId: 't3_other' }), { puzzle: 1 }));
    expect([error.code, error.status]).toEqual(['unbound-post', 404]);
  });

  it('409 already-solved when the player has already solved the puzzle', async () => {
    const { service } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    const error = await rejection(service.reveal(ctx(), { puzzle: 1 }));
    expect([error.code, error.status]).toEqual(['already-solved', 409]);
    expect((await service.game(ctx())).player?.state).toBe('solved');
  });

  it('ADR-0012: a reveal that cannot take the lock is answered 503 server-error', async () => {
    const redis = createMemoryRedis();
    const store = createResultStore(redis, { sleep: () => Promise.resolve() });
    await store.bindPost(POST, 1);
    const service = createGameService({ store, reddit: createFakeReddit(), clock: () => DAY_ONE, launch: LAUNCH });
    await redis.set('lock:u1:1', 'another-save', { expiration: new Date(DAY_ONE.getTime() + 3_600_000) });
    const error = await rejection(service.reveal(ctx(), { puzzle: 1 }));
    expect([error.code, error.status]).toEqual(['server-error', 503]);
  });

  it('ADR-0012: concurrent solve before recordReveal acquires the lock rejects reveal with 409 already-solved and preserves flair', async () => {
    const p2 = getPuzzle(2);
    if (!p2) throw new Error('puzzle 2 missing from the library');
    const inner = createMemoryRedis();
    let releaseSolveHGet: (() => void) | undefined;
    let blockNextPuzzleHGet = false;
    const gated = new Proxy(inner, {
      get(target, prop, receiver) {
        if (prop === 'hGet') {
          return async (key: string, field: string) => {
            const result = await target.hGet(key, field);
            if (blockNextPuzzleHGet && key === 'u:u1:puzzles' && field === '2') {
              blockNextPuzzleHGet = false;
              await new Promise<void>((resolve) => {
                releaseSolveHGet = resolve;
              });
            }
            return result;
          };
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    let markRevealWaiting: (() => void) | undefined;
    const revealWaiting = new Promise<void>((resolve) => {
      markRevealWaiting = resolve;
    });
    let markSolveDone: (() => void) | undefined;
    const solveDone = new Promise<void>((resolve) => {
      markSolveDone = resolve;
    });
    const store = createResultStore(gated, {
      sleep: async () => {
        markRevealWaiting?.();
        markRevealWaiting = undefined;
        await solveDone;
      },
    });
    const reddit = createFakeReddit();
    const setFlairSpy = vi.spyOn(reddit, 'setFlairText');
    let current = DAY_ONE;
    const service = createGameService({ store, reddit, clock: () => current, launch: LAUNCH });
    await store.bindPost(POST, 1);
    await store.bindPost('t3_post2', 2);

    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    await service.setFlair(ctx(), { on: true });
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 1');
    setFlairSpy.mockClear();

    current = new Date('2026-12-09T10:00:00Z');
    blockNextPuzzleHGet = true;
    const solveOp = service.solve(ctx({ postId: 't3_post2' }), { puzzle: 2, placements: [...p2.solution] });
    while (!releaseSolveHGet) await new Promise((resolve) => setTimeout(resolve, 0));

    const revealOp = service.reveal(ctx({ postId: 't3_post2' }), { puzzle: 2 });
    await revealWaiting;
    releaseSolveHGet();

    const solveRes = await solveOp;
    expect(solveRes.streak).toBe(2);
    markSolveDone?.();

    const error = await rejection(revealOp);
    expect([error.code, error.status]).toEqual(['already-solved', 409]);
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 2');
    expect(setFlairSpy).not.toHaveBeenCalledWith('ada', 'SignalCraft streak 0');
    const gameRes = await service.game(ctx({ postId: 't3_post2' }));
    expect(gameRes.player?.state).toBe('solved');
    expect(gameRes.player?.streak).toBe(2);
  });

  it('AC-78, AC-89: repeating reveal on an already-revealed puzzle is idempotent and does not rewrite flair', async () => {
    const { service, store, reddit, setNow } = await setup();
    const p2 = getPuzzle(2);
    if (!p2) throw new Error('puzzle 2 missing from the library');
    await store.bindPost('t3_post2', 2);

    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    await service.setFlair(ctx(), { on: true });
    setNow(new Date('2026-12-09T10:00:00Z'));

    const first = await service.reveal(ctx({ postId: 't3_post2' }), { puzzle: 2 });
    expect(first).toEqual({ solution: [...p2.solution], streak: 0 });
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 0');

    const setFlairSpy = vi.spyOn(reddit, 'setFlairText');
    const second = await service.reveal(ctx({ postId: 't3_post2' }), { puzzle: 2 });
    expect(second).toEqual({ solution: [...p2.solution], streak: 0 });
    expect(setFlairSpy).not.toHaveBeenCalled();
  });
});

describe('tutorialDone', () => {
  it('stores the tutorial flag for a logged-in player', async () => {
    const { service } = await setup();
    await service.tutorialDone(ctx());
    expect((await service.game(ctx())).player?.tutorialDone).toBe(true);
  });

  it('401 logged-out when there is no user', async () => {
    const { service } = await setup();
    const error = await rejection(service.tutorialDone(ctx({ userId: undefined })));
    expect([error.code, error.status]).toEqual(['logged-out', 401]);
  });
});

describe('share', () => {
  it('AC-82, AC-83: posts one comment on the bound post with server-built text, stores sharedParts, and returns posted', async () => {
    const { service, reddit, store } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });

    const res: ShareResponse = await service.share(ctx(), { puzzle: 1 });
    const expectedText = buildShareText({
      puzzle: 1,
      rank: 'par',
      parts: puzzle.par,
      par: puzzle.par,
      streak: 1,
      placements: PAR_SOLUTION,
    });
    expect(res.status).toBe('posted');
    expect(res.commentId).toMatch(/^t1_/);
    expect(res.text).toBe(expectedText);
    expect(reddit.callsTo('commentAsPlayer')).toEqual([
      { method: 'commentAsPlayer', args: [POST, expectedText] },
    ]);
    expect((await store.playerView('u1', 1, 1)).sharedParts).toBe(puzzle.par);
    expect((await service.game(ctx())).player?.sharedParts).toBe(puzzle.par);
  });

  it('AC-84: a failing comment throws 502 comment-failed with the copy-box text and does not mark shared', async () => {
    const { service, reddit, store } = await setup();
    const consoleError = console.error;
    console.error = () => undefined;
    try {
      await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
      reddit.failWith('commentAsPlayer', new Error('permission declined'));

      const error = await rejection(service.share(ctx(), { puzzle: 1 }));
      const expectedText = buildShareText({
        puzzle: 1,
        rank: 'par',
        parts: puzzle.par,
        par: puzzle.par,
        streak: 1,
        placements: PAR_SOLUTION,
      });
      expect([error.code, error.status]).toEqual(['comment-failed', 502]);
      expect(error.text).toBe(expectedText);
      expect((await store.playerView('u1', 1, 1)).sharedParts).toBeNull();
    } finally {
      console.error = consoleError;
    }
  });

  it('AC-85: sharing the same best twice throws 409 already-shared; improving to fewer parts allows sharing again', async () => {
    const { service, reddit } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });

    const first = await service.share(ctx(), { puzzle: 1 });
    expect(first.text).toContain(`${puzzle.par + 1} parts`);

    const dup = await rejection(service.share(ctx(), { puzzle: 1 }));
    expect([dup.code, dup.status]).toEqual(['already-shared', 409]);
    expect(reddit.callsTo('commentAsPlayer')).toHaveLength(1);

    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    const improved = await service.share(ctx(), { puzzle: 1 });
    expect(improved.text).toContain(`${puzzle.par} parts`);
    expect(reddit.callsTo('commentAsPlayer')).toHaveLength(2);
  });

  it('AC-86: unsolved or revealed puzzles throw 409 not-solved and post no comment', async () => {
    const { service, reddit } = await setup();
    const unsolved = await rejection(service.share(ctx(), { puzzle: 1 }));
    expect([unsolved.code, unsolved.status]).toEqual(['not-solved', 409]);

    await service.reveal(ctx(), { puzzle: 1 });
    const revealed = await rejection(service.share(ctx(), { puzzle: 1 }));
    expect([revealed.code, revealed.status]).toEqual(['not-solved', 409]);
    expect(reddit.callsTo('commentAsPlayer')).toEqual([]);
  });

  it('401 logged-out, 404 unbound-post, and 400 wrong-puzzle reject before posting', async () => {
    const { service, reddit } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });

    const loggedOut = await rejection(service.share(ctx({ userId: undefined }), { puzzle: 1 }));
    expect([loggedOut.code, loggedOut.status]).toEqual(['logged-out', 401]);

    const unbound = await rejection(service.share(ctx({ postId: 't3_other' }), { puzzle: 1 }));
    expect([unbound.code, unbound.status]).toEqual(['unbound-post', 404]);

    const wrong = await rejection(service.share(ctx(), { puzzle: 2 }));
    expect([wrong.code, wrong.status]).toEqual(['wrong-puzzle', 400]);

    expect(reddit.callsTo('commentAsPlayer')).toEqual([]);
  });

  it('ADR-0012: when markShared cannot take the save lock, returns 503 server-error', async () => {
    const redis = createMemoryRedis();
    const store = createResultStore(redis, { sleep: () => Promise.resolve() });
    await store.bindPost(POST, 1);
    const service = createGameService({ store, reddit: createFakeReddit(), clock: () => DAY_ONE, launch: LAUNCH });
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    await redis.set('lock:u1:1', 'another-save', { expiration: new Date(DAY_ONE.getTime() + 3_600_000) });

    const error = await rejection(service.share(ctx(), { puzzle: 1 }));
    expect([error.code, error.status]).toEqual(['server-error', 503]);
  });
});

describe('flair', () => {
  it('AC-80, AC-117: first on-day solve with unset pref prompts once; second solve does not; own streak text is hidden', async () => {
    const { service, reddit } = await setup();
    await reddit.setFlairText('ada', 'Cable wrangler');

    const first = await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });
    expect(first.flairPrompt).toEqual({ currentFlair: 'Cable wrangler' });
    expect((await service.game(ctx())).player?.flairPrompt).toEqual({ currentFlair: 'Cable wrangler' });

    const second = await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    expect(second.flairPrompt).toBeNull();

    // Own streak text is not reported as a replacement (AC-117).
    await reddit.setFlairText('grace', 'SignalCraft streak 3');
    const graceSolve = await service.solve(ctx({ userId: 'u2', username: 'grace' }), {
      puzzle: 1,
      placements: PAR_SOLUTION,
    });
    expect(graceSolve.flairPrompt).toEqual({ currentFlair: null });
    expect((await service.game(ctx({ userId: 'u2', username: 'grace' }))).player?.flairPrompt).toEqual({
      currentFlair: null,
    });
  });

  it('AC-111, AC-112: setFlair toggles on/off, updates flair on streak changes, and restores prevFlair or clears', async () => {
    const { service, store, reddit, setNow } = await setup();
    const p2 = getPuzzle(2);
    const p3 = getPuzzle(3);
    if (!p2 || !p3) throw new Error('puzzles 2..3 missing from the library');
    await store.bindPost('t3_post2', 2);
    await store.bindPost('t3_post3', 3);
    await reddit.setFlairText('ada', 'Cable wrangler');

    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    const onRes: FlairResponse = await service.setFlair(ctx(), { on: true });
    expect(onRes).toEqual({ flair: 'on' });
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 1');
    expect((await service.game(ctx())).player).toMatchObject({ flair: 'on', flairPrompt: null });

    // Next day's on-day solve bumps streak -> resets flair.
    setNow(new Date('2026-12-09T10:00:00Z'));
    await service.solve(ctx({ postId: 't3_post2' }), { puzzle: 2, placements: [...p2.solution] });
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 2');

    // On-day reveal drops streak to 0 -> resets flair to 0.
    setNow(new Date('2026-12-10T10:00:00Z'));
    await service.reveal(ctx({ postId: 't3_post3' }), { puzzle: 3 });
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 0');

    // Turning off restores prevFlair.
    expect(await service.setFlair(ctx(), { on: false })).toEqual({ flair: 'off' });
    expect(await reddit.currentFlair('ada')).toBe('Cable wrangler');

    // "Not now" from unset stores off without touching Reddit and never prompts again.
    await reddit.setFlairText('grace', 'Original');
    const graceCtx = ctx({ userId: 'u2', username: 'grace' });
    expect(await service.setFlair(graceCtx, { on: false })).toEqual({ flair: 'off' });
    expect(await reddit.currentFlair('grace')).toBe('Original');
    expect((await service.solve(graceCtx, { puzzle: 1, placements: PAR_SOLUTION })).flairPrompt).toBeNull();
  });

  it('AC-81: flair failures store unavailable, log, and never fail solve, reveal, or setFlair', async () => {
    const { service, store, reddit, setNow } = await setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const p2 = getPuzzle(2);
      if (!p2) throw new Error('puzzle 2 missing from the library');
      await store.bindPost('t3_post2', 2);

      await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
      reddit.failWith('setFlairText', 'unavailable');
      expect(await service.setFlair(ctx(), { on: true })).toEqual({ flair: 'unavailable' });
      expect((await service.game(ctx())).player?.flair).toBe('unavailable');

      // When setFlairText fails on a later streak change, solve still succeeds and marks unavailable.
      reddit.failWith('setFlairText', null);
      await service.setFlair(ctx(), { on: true });
      reddit.failWith('setFlairText', 'unavailable');
      setNow(new Date('2026-12-09T10:00:00Z'));
      const day2 = await service.solve(ctx({ postId: 't3_post2' }), { puzzle: 2, placements: [...p2.solution] });
      expect(day2.streak).toBe(2);
      expect((await service.game(ctx({ postId: 't3_post2' }))).player?.flair).toBe('unavailable');
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('401 logged-out when calling setFlair without a user', async () => {
    const { service } = await setup();
    const error = await rejection(service.setFlair(ctx({ userId: undefined, username: undefined }), { on: true }));
    expect([error.code, error.status]).toEqual(['logged-out', 401]);
  });
});
