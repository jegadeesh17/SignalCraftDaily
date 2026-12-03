import { describe, expect, it } from 'vitest';
import type { GameResponse, SolveResponse, SplashResponse } from '../../shared/api';
import type { Placement } from '../../shared/engine';
import { getPuzzle } from '../../shared/puzzles/library';
import { createFakeReddit } from '../platform/fake-reddit';
import type { RequestCtx } from '../platform/context';
import { createMemoryRedis } from '../store/memory-redis';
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
  const store = createResultStore(createMemoryRedis());
  const reddit = createFakeReddit();
  let current = now;
  const service = createGameService({ store, reddit, clock: () => current, launch: LAUNCH });
  await store.bindPost(POST, 1);
  return { store, reddit, service, setNow: (d: Date) => (current = d) };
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

  it('returns a logged-out response with player null and stats null', async () => {
    const { service, store } = await setup();
    const res = await service.game(ctx({ userId: undefined, username: undefined }));
    expect(res.player).toBeNull();
    expect(res.stats).toBeNull();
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

  it('AC-60: a returning solver gets state solved with the best and its rank', async () => {
    const { service } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    const res: GameResponse = await service.game(ctx());
    expect(res.player?.state).toBe('solved');
    expect(res.player?.best).toEqual({ parts: puzzle.par, rank: 'par', placements: PAR_SOLUTION });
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
    expect(res.solvers).toBeNull();
    expect(res.me).toBeNull();
    expect(keysAtAnyDepth(JSON.parse(JSON.stringify(res)))).not.toContain('solution');
  });

  it('flags an archive post', async () => {
    const { service } = await setup(DAY_THREE);
    expect((await service.splash(ctx())).isArchive).toBe(true);
  });

  it('shows me with rank and best parts once solved, and never for a logged-out viewer', async () => {
    const { service } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });
    expect((await service.splash(ctx())).me).toEqual({ rank: 'solved', bestParts: puzzle.par + 1 });
    const out = await service.splash(ctx({ userId: undefined, username: undefined }));
    expect(out.me).toBeNull();
  });

  it('404 unbound-post for an unbound post', async () => {
    const { service } = await setup();
    const error = await rejection(service.splash(ctx({ postId: 't3_other' })));
    expect([error.code, error.status]).toEqual(['unbound-post', 404]);
  });
});

describe('solve', () => {
  it('AC-50: replays on the server, counts the parts and stores the best', async () => {
    const { service, store } = await setup();
    const res: SolveResponse = await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    expect(res).toEqual({
      improved: true,
      best: { parts: puzzle.par, rank: 'par', placements: PAR_SOLUTION },
      streak: null,
      stats: null,
      flairPrompt: null,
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

  it('AC-57: a better solve replaces the best', async () => {
    const { service } = await setup();
    await service.solve(ctx(), { puzzle: 1, placements: ABOVE_PAR });
    const res = await service.solve(ctx(), { puzzle: 1, placements: PAR_SOLUTION });
    expect(res.improved).toBe(true);
    expect(res.best).toMatchObject({ parts: puzzle.par, rank: 'par' });
    expect((await service.game(ctx())).player?.best?.parts).toBe(puzzle.par);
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

  it('AC-79: decides on-day from the clock at receipt and reports it to the store', async () => {
    const store = createResultStore(createMemoryRedis());
    const onDay: boolean[] = [];
    const recordSolve = store.recordSolve.bind(store);
    store.recordSolve = async (userId, solve) => {
      onDay.push(solve.onDay);
      return recordSolve(userId, solve);
    };
    await store.bindPost(POST, 1);
    let now = DAY_ONE;
    const service = createGameService({
      store,
      reddit: createFakeReddit(),
      clock: () => now,
      launch: LAUNCH,
    });
    await service.solve(ctx({ userId: 'a' }), { puzzle: 1, placements: PAR_SOLUTION });
    now = DAY_THREE;
    await service.solve(ctx({ userId: 'b' }), { puzzle: 1, placements: PAR_SOLUTION });
    expect(onDay).toEqual([true, false]);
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
