import { describe, expect, it, vi } from 'vitest';
import type { Hono } from 'hono';
import type {
  ErrorResponse,
  GameResponse,
  SolveResponse,
  SplashResponse,
} from '../../shared/api';
import { PART_KINDS, judge } from '../../shared/engine';
import type { PartKind, Placement } from '../../shared/engine';
import { getPuzzle } from '../../shared/puzzles/library';
import type { LibraryPuzzle } from '../../shared/puzzles/library';
import { createApp } from '../app';
import { createGameService } from '../game/service';
import type { RequestCtx } from '../platform/context';
import { createFakeReddit } from '../platform/fake-reddit';
import { createMemoryRedis } from '../store/memory-redis';
import type { RedisLike } from '../store/redis-like';
import { createResultStore } from '../store/results';
import type { ResultStoreOptions } from '../store/results';

const LAUNCH = '2026-12-08';
const NOW = new Date('2026-12-08T10:00:00Z');
const POST = 't3_day1';
const ADA: RequestCtx = { userId: 't2_ada', username: 'ada', postId: POST, subredditName: 'test_sub' };
const GRACE: RequestCtx = { userId: 't2_grace', username: 'grace', postId: POST, subredditName: 'test_sub' };
const LOGGED_OUT: RequestCtx = { postId: POST, subredditName: 'test_sub' };

function libraryPuzzle(n: number): LibraryPuzzle {
  const puzzle = getPuzzle(n);
  if (puzzle === undefined) throw new Error(`puzzle ${n} is missing from the library`);
  return puzzle;
}

const puzzle1 = libraryPuzzle(1);
const PAR_SOLUTION: Placement[] = [...puzzle1.solution];

interface Write {
  op: string;
  key: string;
  payload: string;
}

/** Wraps a Redis store and logs every write, so a test can check what reaches storage. */
function logWrites(inner: RedisLike): { redis: RedisLike; writes: Write[] } {
  const writes: Write[] = [];
  const redis: RedisLike = {
    get: (key) => inner.get(key),
    hGet: (key, field) => inner.hGet(key, field),
    hGetAll: (key) => inner.hGetAll(key),
    zScore: (key, member) => inner.zScore(key, member),
    zCard: (key) => inner.zCard(key),
    zRange: (key, min, max, options) => inner.zRange(key, min, max, options),
    set: (key, value, options) => {
      writes.push({ op: 'set', key, payload: value });
      return inner.set(key, value, options);
    },
    del: (...keys) => {
      for (const key of keys) writes.push({ op: 'del', key, payload: '' });
      return inner.del(...keys);
    },
    hSet: (key, fieldValues) => {
      writes.push({ op: 'hSet', key, payload: JSON.stringify(fieldValues) });
      return inner.hSet(key, fieldValues);
    },
    hDel: (key, fields) => {
      writes.push({ op: 'hDel', key, payload: fields.join(',') });
      return inner.hDel(key, fields);
    },
    zAdd: (key, ...members) => {
      writes.push({ op: 'zAdd', key, payload: JSON.stringify(members) });
      return inner.zAdd(key, ...members);
    },
    zRem: (key, members) => {
      writes.push({ op: 'zRem', key, payload: members.join(',') });
      return inner.zRem(key, members);
    },
  };
  return { redis, writes };
}

async function setup(start: RequestCtx = ADA, storeOptions: ResultStoreOptions = {}) {
  const clock = () => NOW;
  const { redis, writes } = logWrites(createMemoryRedis(clock));
  const store = createResultStore(redis, { now: clock, ...storeOptions });
  const service = createGameService({ store, reddit: createFakeReddit(), clock, launch: LAUNCH });
  await store.bindPost(POST, 1);
  writes.length = 0; // the binding is setup, not a write under test
  let current = start;
  const app = createApp({ service, readCtx: () => current });
  return {
    app,
    redis,
    store,
    writes,
    viewAs: (next: RequestCtx) => {
      current = next;
    },
  };
}

async function get(app: Hono, path: string): Promise<Response> {
  return app.request(path);
}

async function post(app: Hono, path: string, body: unknown = {}): Promise<Response> {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw,
  });
}

async function solve(app: Hono, placements: Placement[], puzzle = 1): Promise<Response> {
  return post(app, '/api/solve', { puzzle, placements });
}

/** Every key a player's writes may touch: user results and prefs, per-puzzle bests, post bindings, and save locks. */
const STORAGE_KEYS = [
  /^u:[^:]+:puzzles$/,
  /^u:[^:]+:streak$/,
  /^u:[^:]+:prefs$/,
  /^p:\d+:best$/,
  /^post:[^:]+$/,
  /^lock:[^:]+:\d+$/,
];

/**
 * Adds one part that leaves puzzle 1 solved, so the run uses one more part than
 * Par. The engine judges the candidate, so the test does not rely on a fixed cell.
 */
function overParSolution(puzzle: LibraryPuzzle): Placement[] {
  const base = [...puzzle.solution];
  const used = new Map<PartKind, number>();
  for (const placement of base) used.set(placement.part, (used.get(placement.part) ?? 0) + 1);
  for (let row = 0; row < puzzle.rows.length; row++) {
    for (let col = 0; col < (puzzle.rows[row]?.length ?? 0); col++) {
      if (puzzle.rows[row]?.[col] !== '.') continue;
      if (base.some((p) => p.row === row && p.col === col)) continue;
      for (const part of PART_KINDS) {
        if ((used.get(part) ?? 0) >= (puzzle.tray[part] ?? 0)) continue;
        const candidate: Placement[] = [...base, { row, col, part, orientation: 0 }];
        const verdict = judge(puzzle, candidate);
        if (verdict.kind === 'solved' && verdict.partsUsed === base.length + 1) return candidate;
      }
    }
  }
  throw new Error('no extra part keeps puzzle 1 solved');
}

describe('solving a bound puzzle through the app (AC-50, AC-60)', () => {
  it('stores the verified solve, then the game and splash views show it with rank Par', async () => {
    const { app } = await setup();

    const before = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(before.player?.state).toBe('new');
    expect(before.player?.best).toBeNull();

    const res = await solve(app, PAR_SOLUTION);
    expect(res.status).toBe(200);
    const body = (await res.json()) as SolveResponse;
    expect(body.improved).toBe(true);
    expect(body.best).toEqual({ parts: puzzle1.par, rank: 'par', placements: PAR_SOLUTION });

    const game = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(game.player?.state).toBe('solved');
    expect(game.player?.best).toEqual({ parts: puzzle1.par, rank: 'par', placements: PAR_SOLUTION });

    const splash = (await (await get(app, '/api/splash')).json()) as SplashResponse;
    expect(splash.me).toEqual({ rank: 'par', bestParts: puzzle1.par });
  });

  it('AC-102, ADR-0011: storage holds the placements and parts count, never a rank, and only allowed keys are written', async () => {
    const { app, writes } = await setup();
    await solve(app, PAR_SOLUTION);

    const keys = [...new Set(writes.map((w) => w.key))];
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(STORAGE_KEYS.some((pattern) => pattern.test(key)), `unexpected key ${key}`).toBe(true);
    }
    for (const write of writes) {
      expect(write.payload).not.toMatch(/rank|under-par/);
    }

    const record = writes.find((w) => w.key === `u:${ADA.userId}:puzzles`);
    expect(record).toBeDefined();
    const stored = JSON.parse(String(JSON.parse(record?.payload ?? '{}')['1'])) as Record<string, unknown>;
    expect(stored).toMatchObject({ v: 1, state: 'solved', bestParts: puzzle1.par });
    expect(stored).not.toHaveProperty('rank');

    const best = writes.find((w) => w.key === 'p:1:best');
    expect(best?.op).toBe('zAdd');
    expect(best?.payload).toBe(JSON.stringify([{ member: ADA.userId, score: puzzle1.par }]));
  });

  it('AC-50: the server counts the parts itself and ignores client-supplied fields', async () => {
    const { app, viewAs } = await setup();
    const res = await post(app, '/api/solve', {
      puzzle: 1,
      placements: PAR_SOLUTION,
      partsUsed: 1,
      userId: GRACE.userId,
      postId: 't3_other',
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SolveResponse;
    expect(body.best.parts).toBe(puzzle1.par);

    viewAs(GRACE);
    const game = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(game.player?.best).toBeNull();
  });

  it('AC-57, AC-58, AC-54: a fewer-parts solve replaces the best, and worse or repeated solves leave it', async () => {
    const { app, store, writes } = await setup();
    const overPar = overParSolution(puzzle1);
    expect(overPar).toHaveLength(puzzle1.par + 1);

    const first = (await (await solve(app, overPar)).json()) as SolveResponse;
    expect(first.improved).toBe(true);
    expect(first.best).toMatchObject({ parts: puzzle1.par + 1, rank: 'solved' });

    const better = (await (await solve(app, PAR_SOLUTION)).json()) as SolveResponse;
    expect(better.improved).toBe(true);
    expect(better.best).toMatchObject({ parts: puzzle1.par, rank: 'par' });

    const nonLockWrites = () => writes.filter((w) => !w.key.startsWith('lock:'));
    const writesBeforeWorse = nonLockWrites().length;
    const worse = (await (await solve(app, overPar)).json()) as SolveResponse;
    expect(worse.improved).toBe(false);
    expect(worse.best).toEqual({ parts: puzzle1.par, rank: 'par', placements: PAR_SOLUTION });

    const repeat = (await (await solve(app, PAR_SOLUTION)).json()) as SolveResponse;
    expect(repeat.improved).toBe(false);
    expect(nonLockWrites()).toHaveLength(writesBeforeWorse);

    const game = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(game.player?.best?.parts).toBe(puzzle1.par);
    expect((await store.stats(1, puzzle1.par)).solvers).toBe(1);
  });

  it('AC-14: two parts on one cell are refused with a duplicate-cell issue', async () => {
    const { app, writes } = await setup();
    const first = PAR_SOLUTION[0];
    if (first === undefined) throw new Error('puzzle 1 has no solution');
    const res = await solve(app, [first, { ...first }]);
    expect(res.status).toBe(422);
    const body = (await res.json()) as ErrorResponse;
    expect(body.issues?.map((i) => i.code)).toContain('duplicate-cell');
    expect(writes).toHaveLength(0);
  });

  it('AC-63: a logged-out solve is refused with 401 logged-out, stores nothing and sends no write', async () => {
    const { app, viewAs, writes } = await setup(LOGGED_OUT);
    const res = await solve(app, PAR_SOLUTION);
    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorResponse).error).toBe('logged-out');
    expect(writes).toHaveLength(0);

    const game = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(game.player).toBeNull();
    viewAs(ADA);
    const after = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(after.player?.state).toBe('new');
  });

  it('AC-51: placements that do not solve return 422 not-solved and store nothing', async () => {
    const { app, writes } = await setup();
    const res = await solve(app, []);
    expect(res.status).toBe(422);
    expect(((await res.json()) as ErrorResponse).error).toBe('not-solved');
    expect(writes).toHaveLength(0);
  });

  it('AC-51, AC-14: placements the rules reject return 422 invalid-placements with the issues, and store nothing', async () => {
    const { app, writes } = await setup();

    const blocked = puzzle1.rows.flatMap((row, r) =>
      [...row].flatMap((ch, c) => (ch === '#' ? [{ row: r, col: c }] : [])),
    )[0];
    if (blocked === undefined) throw new Error('puzzle 1 has no blocked cell');
    const onBlocked = await solve(app, [{ ...blocked, part: 'bend', orientation: 0 }]);
    expect(onBlocked.status).toBe(422);
    const blockedBody = (await onBlocked.json()) as ErrorResponse;
    expect(blockedBody.error).toBe('invalid-placements');
    expect(blockedBody.issues).toEqual([{ index: 0, code: 'not-empty-cell' }]);

    const splitterCount = PAR_SOLUTION.filter((p) => p.part === 'splitter').length;
    expect(puzzle1.tray.splitter).toBe(splitterCount);
    const freeCell = puzzle1.rows.flatMap((row, r) =>
      [...row].flatMap((ch, c) => (ch === '.' ? [{ row: r, col: c }] : [])),
    ).find((cell) => !PAR_SOLUTION.some((p) => p.row === cell.row && p.col === cell.col));
    if (freeCell === undefined) throw new Error('puzzle 1 has no free cell');
    const overTray = await solve(app, [...PAR_SOLUTION, { ...freeCell, part: 'splitter', orientation: 0 }]);
    expect(overTray.status).toBe(422);
    expect(((await overTray.json()) as ErrorResponse).issues).toEqual([
      expect.objectContaining({ code: 'over-tray' }),
    ]);

    expect(writes).toHaveLength(0);
  });

  it('AC-55: a request for another puzzle than the post is refused with 400 wrong-puzzle', async () => {
    const { app, writes } = await setup();
    const res = await solve(app, [...libraryPuzzle(2).solution], 2);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('wrong-puzzle');
    expect(writes).toHaveLength(0);
  });

  it('malformed bodies are refused with 400 bad-request before any rule runs', async () => {
    const { app, writes } = await setup();
    const bodies: unknown[] = [
      'not json',
      {},
      { puzzle: 1 },
      { puzzle: 1, placements: 'bend' },
      { puzzle: 0, placements: [] },
      { puzzle: '1', placements: [] },
      { puzzle: 1.5, placements: [] },
      { puzzle: 1, placements: [{ row: 0.5, col: 0, part: 'bend', orientation: 0 }] },
      { puzzle: 1, placements: [{ row: 0, col: 0, part: 'bend', orientation: 1.5 }] },
      { puzzle: 1, placements: [{ row: 0, col: 0, part: 'bend' }] },
      { puzzle: 1, placements: Array.from({ length: 37 }, () => ({ row: 0, col: 0, part: 'bend', orientation: 0 })) },
    ];
    for (const body of bodies) {
      const res = await post(app, '/api/solve', body);
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
    }
    expect(writes).toHaveLength(0);
  });

  it('placements the engine cannot place are refused with 422 and a coded issue, not a server error', async () => {
    const { app, writes } = await setup();
    const cases: Array<{ placement: Placement; code: string }> = [
      { placement: { row: -1, col: 0, part: 'bend', orientation: 0 }, code: 'out-of-bounds' },
      { placement: { row: 0, col: 0, part: 'bend', orientation: 9 as Placement['orientation'] }, code: 'bad-orientation' },
      { placement: { row: 0, col: 0, part: 'dragon' as PartKind, orientation: 0 }, code: 'unknown-part' },
    ];
    for (const { placement, code } of cases) {
      const res = await solve(app, [placement]);
      expect(res.status, code).toBe(422);
      const body = (await res.json()) as ErrorResponse;
      expect(body.error).toBe('invalid-placements');
      expect(body.issues?.map((i) => i.code)).toContain(code);
    }
    expect(writes).toHaveLength(0);
  });
});

describe('tutorial flag through the app (AC-27)', () => {
  it('stores the flag per user and the game view reflects it', async () => {
    const { app, viewAs } = await setup();
    const before = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(before.player?.tutorialDone).toBe(false);

    const res = await post(app, '/api/tutorial-done');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const after = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(after.player?.tutorialDone).toBe(true);

    expect((await post(app, '/api/tutorial-done')).status).toBe(200);

    viewAs(GRACE);
    const other = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(other.player?.tutorialDone).toBe(false);
  });

  it('AC-63: a logged-out tutorial-done is refused with 401 and writes nothing', async () => {
    const { app, writes } = await setup(LOGGED_OUT);
    const res = await post(app, '/api/tutorial-done');
    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorResponse).error).toBe('logged-out');
    expect(writes).toHaveLength(0);
  });
});

describe('views for viewers and posts (AC-18, AC-19, AC-63)', () => {
  it('splash shows the solver\'s own rank and no one else\'s, and a logged-out viewer none', async () => {
    const { app, viewAs } = await setup();
    await solve(app, PAR_SOLUTION);

    const own = (await (await get(app, '/api/splash')).json()) as SplashResponse;
    expect(own.me).toEqual({ rank: 'par', bestParts: puzzle1.par });

    viewAs(GRACE);
    const other = (await (await get(app, '/api/splash')).json()) as SplashResponse;
    expect(other.me).toBeNull();

    viewAs(LOGGED_OUT);
    const anon = (await (await get(app, '/api/splash')).json()) as SplashResponse;
    expect(anon.me).toBeNull();
  });

  it('AC-18: no solution placement reaches a new player through the game or splash body', async () => {
    const { app, viewAs } = await setup();
    viewAs(GRACE);
    for (const path of ['/api/game', '/api/splash']) {
      const text = await (await get(app, path)).text();
      expect(text).not.toContain('"solution"');
      expect(text).not.toContain('"orientation"');
    }
  });

  it('a best for one puzzle does not show on another post (AC-57 per puzzle)', async () => {
    const { app, store, viewAs } = await setup();
    await store.bindPost('t3_day2', 2);
    await solve(app, PAR_SOLUTION);

    viewAs({ ...ADA, postId: 't3_day2' });
    const game = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(game.puzzle.number).toBe(2);
    expect(game.player?.state).toBe('new');
    expect(game.player?.best).toBeNull();

    const solution2 = await solve(app, [...libraryPuzzle(2).solution], 2);
    expect(solution2.status).toBe(200);
    expect(((await solution2.json()) as SolveResponse).improved).toBe(true);
  });

  it('a post with no binding is 404 unbound-post on every route, even for a solve', async () => {
    const { app, viewAs } = await setup();
    viewAs({ userId: ADA.userId, username: ADA.username, postId: 't3_unknown', subredditName: 'test_sub' });
    for (const path of ['/api/splash', '/api/game']) {
      const res = await get(app, path);
      expect(res.status, path).toBe(404);
      expect(((await res.json()) as ErrorResponse).error).toBe('unbound-post');
    }
    const res = await solve(app, PAR_SOLUTION);
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorResponse).error).toBe('unbound-post');

    viewAs({ userId: ADA.userId, username: ADA.username, subredditName: 'test_sub' });
    expect((await get(app, '/api/game')).status).toBe(404);
  });

  it('a stored binding that is not a puzzle number is a 500 with no detail in the body', async () => {
    const inner = createMemoryRedis();
    await inner.set('post:t3_corrupt', 'abc');
    const store = createResultStore(inner);
    const service = createGameService({ store, reddit: createFakeReddit(), clock: () => NOW, launch: LAUNCH });
    const app = createApp({ service, readCtx: () => ({ ...ADA, postId: 't3_corrupt' }) });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const res = await get(app, '/api/splash');
      expect(res.status).toBe(500);
      const text = await res.text();
      expect(text).toContain('server-error');
      expect(text).not.toContain('Stored value');
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('isArchive is true once the puzzle date has passed', async () => {
    const inner = createMemoryRedis();
    const store = createResultStore(inner);
    await store.bindPost(POST, 1);
    const later = new Date('2026-12-10T10:00:00Z');
    const service = createGameService({ store, reddit: createFakeReddit(), clock: () => later, launch: LAUNCH });
    const app = createApp({ service, readCtx: () => ADA });
    const game = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(game.isArchive).toBe(true);
    const splash = (await (await get(app, '/api/splash')).json()) as SplashResponse;
    expect(splash.isArchive).toBe(true);
  });
});

describe('saves that overlap in time (AC-57, AC-58)', () => {
  it.each([
    ['the better save first', 'better-first'],
    ['the worse save first', 'worse-first'],
  ] as const)('two saves in flight at once keep the better result when %s', async (_label, order) => {
    const { app, redis } = await setup();
    const overPar = overParSolution(puzzle1);
    const calls =
      order === 'better-first'
        ? [solve(app, PAR_SOLUTION), solve(app, overPar)]
        : [solve(app, overPar), solve(app, PAR_SOLUTION)];
    await Promise.all(calls);

    const game = (await (await get(app, '/api/game')).json()) as GameResponse;
    expect(game.player?.best?.parts).toBe(puzzle1.par);
    expect(game.player?.best?.rank).toBe('par');
    expect(await redis.zScore('p:1:best', ADA.userId!)).toBe(puzzle1.par);
  });

  it('ADR-0012, AC-52: a held save lock answers 503 server-error without writing or blocking other players or puzzles', async () => {
    const { app, redis, store, writes, viewAs } = await setup(ADA, { sleep: () => Promise.resolve() });
    await store.bindPost('t3_day2', 2);
    await redis.set(`lock:${ADA.userId!}:1`, 'other-save', {
      nx: true,
      expiration: new Date(NOW.getTime() + 60_000),
    });
    writes.length = 0;

    const busy = await solve(app, PAR_SOLUTION);
    expect(busy.status).toBe(503);
    expect((await busy.json()) as ErrorResponse).toMatchObject({ error: 'server-error' });
    expect(writes.filter((w) => !w.key.startsWith('lock:'))).toHaveLength(0);
    expect(await redis.hGetAll(`u:${ADA.userId!}:puzzles`)).toEqual({});
    expect(await redis.zCard('p:1:best')).toBe(0);

    // Another puzzle for the same player and the same puzzle for another player still save.
    viewAs({ ...ADA, postId: 't3_day2' });
    expect((await solve(app, [...libraryPuzzle(2).solution], 2)).status).toBe(200);

    viewAs(GRACE);
    expect((await solve(app, PAR_SOLUTION)).status).toBe(200);
  });
});
