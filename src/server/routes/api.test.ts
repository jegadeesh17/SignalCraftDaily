import { describe, expect, it, vi } from 'vitest';
import type { Hono } from 'hono';
import type {
  ErrorResponse,
  FlairResponse,
  GameResponse,
  RevealResponse,
  ShareResponse,
  SolveResponse,
  SplashResponse,
} from '../../shared/api';
import type { Placement } from '../../shared/engine';
import { getPuzzle } from '../../shared/puzzles/library';
import { createApp } from '../app';
import { createGameService } from '../game/service';
import type { GameService } from '../game/service';
import type { RequestCtx } from '../platform/context';
import { createFakeReddit } from '../platform/fake-reddit';
import { createMemoryRedis } from '../store/memory-redis';
import { createResultStore } from '../store/results';

const LAUNCH = '2026-12-08';
const NOW = new Date('2026-12-08T10:00:00Z');
const POST = 't3_post1';

const puzzle = getPuzzle(1);
if (!puzzle) throw new Error('puzzle 1 missing from the library');
const PAR_SOLUTION: Placement[] = [...puzzle.solution];
const ABOVE_PAR: Placement[] = [...PAR_SOLUTION, { row: 0, col: 5, part: 'bend', orientation: 0 }];

const LOGGED_IN: RequestCtx = { userId: 'u1', username: 'ada', postId: POST, subredditName: 'sub' };
const LOGGED_OUT: RequestCtx = { postId: POST, subredditName: 'sub' };

async function setup(ctx: RequestCtx = LOGGED_IN) {
  const store = createResultStore(createMemoryRedis());
  const reddit = createFakeReddit();
  const service = createGameService({
    store,
    reddit,
    clock: () => NOW,
    launch: LAUNCH,
  });
  await store.bindPost(POST, 1);
  let current = ctx;
  const app = createApp({ service, readCtx: () => current });
  return { app, store, reddit, setCtx: (next: RequestCtx) => (current = next) };
}

function postJson(app: Hono, path: string, body: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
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

describe('POST /api/solve', () => {
  it('AC-50: a solving body returns 200 SolveResponse and the store holds the best', async () => {
    const { app, store } = await setup();
    const res = await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SolveResponse;
    expect(body.improved).toBe(true);
    expect(body.best.parts).toBe(puzzle.par);
    expect(body.best.rank).toBeDefined();
    expect(body.streak).toBe(1);
    expect(body.stats).toEqual({ solvers: 1, atParPercent: null });
    const view = await store.playerView('u1', 1, 1);
    expect(view.state).toBe('solved');
    expect(view.best?.parts).toBe(puzzle.par);
  });

  it('AC-51: placements that do not solve return 422 not-solved', async () => {
    const { app, store } = await setup();
    const res = await postJson(app, '/api/solve', { puzzle: 1, placements: [] });
    expect(res.status).toBe(422);
    const body = (await res.json()) as ErrorResponse;
    expect(body.error).toBe('not-solved');
    expect(typeof body.message).toBe('string');
    expect((await store.playerView('u1', 1, 1)).state).toBe('new');
  });

  it('AC-51: invalid placements return 422 invalid-placements with issues', async () => {
    const { app } = await setup();
    const placements = [PAR_SOLUTION[0], PAR_SOLUTION[0]];
    const res = await postJson(app, '/api/solve', { puzzle: 1, placements });
    expect(res.status).toBe(422);
    const body = (await res.json()) as ErrorResponse;
    expect(body.error).toBe('invalid-placements');
    expect(body.issues?.length).toBeGreaterThan(0);
  });

  it('AC-55: a request for another puzzle returns 400 wrong-puzzle', async () => {
    const { app } = await setup();
    const res = await postJson(app, '/api/solve', { puzzle: 2, placements: PAR_SOLUTION });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('wrong-puzzle');
  });

  it('AC-63: a logged-out viewer gets 401 logged-out and nothing is stored', async () => {
    const { app, store } = await setup(LOGGED_OUT);
    const res = await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });
    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorResponse).error).toBe('logged-out');
    expect((await store.playerView('u1', 1, 1)).state).toBe('new');
  });

  it.each([
    ['a missing placements list', { puzzle: 1 }],
    ['a non-integer puzzle', { puzzle: 'one', placements: [] }],
    ['a malformed placement', { puzzle: 1, placements: [{ row: 'x' }] }],
    ['too many placements', { puzzle: 1, placements: Array(37).fill(PAR_SOLUTION[0]) }],
    ['a null body', null],
    ['an array body', []],
  ])('returns 400 bad-request for %s', async (_name, body) => {
    const { app } = await setup();
    const res = await postJson(app, '/api/solve', body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
  });

  it('returns 400 bad-request for a body that is not JSON', async () => {
    const { app } = await setup();
    const res = await app.request('/api/solve', { method: 'POST', body: 'not json' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
  });

  it('AC-90: returns 409 revealed when solving a puzzle that was already revealed', async () => {
    const { app } = await setup();
    const revealRes = await postJson(app, '/api/reveal', { puzzle: 1 });
    expect(revealRes.status).toBe(200);
    const solveRes = await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });
    expect(solveRes.status).toBe(409);
    expect(((await solveRes.json()) as ErrorResponse).error).toBe('revealed');
  });
});

describe('POST /api/reveal', () => {
  it('AC-89, AC-90: returns 200 RevealResponse, sets state revealed, and game() exposes revealedSolution', async () => {
    const { app, store } = await setup();
    const res = await postJson(app, '/api/reveal', { puzzle: 1 });
    expect(res.status).toBe(200);
    const body = (await res.json()) as RevealResponse;
    expect(body).toEqual({ solution: PAR_SOLUTION, streak: 0 });
    expect((await store.playerView('u1', 1, 1)).state).toBe('revealed');

    const gameRes = await app.request('/api/game');
    const gameBody = (await gameRes.json()) as GameResponse;
    expect(gameBody.player?.state).toBe('revealed');
    expect(gameBody.player?.revealedSolution).toEqual(PAR_SOLUTION);
  });

  it('returns 401 logged-out without a user', async () => {
    const { app } = await setup(LOGGED_OUT);
    const res = await postJson(app, '/api/reveal', { puzzle: 1 });
    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorResponse).error).toBe('logged-out');
  });

  it('returns 409 already-solved when the puzzle is already solved', async () => {
    const { app } = await setup();
    await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });
    const res = await postJson(app, '/api/reveal', { puzzle: 1 });
    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorResponse).error).toBe('already-solved');
  });

  it('returns 400 wrong-puzzle when puzzle does not match the post', async () => {
    const { app } = await setup();
    const res = await postJson(app, '/api/reveal', { puzzle: 2 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('wrong-puzzle');
  });

  it('returns 404 unbound-post for an unbound post', async () => {
    const { app, setCtx } = await setup();
    setCtx({ ...LOGGED_IN, postId: 't3_other' });
    const res = await postJson(app, '/api/reveal', { puzzle: 1 });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorResponse).error).toBe('unbound-post');
  });

  it.each([
    ['a missing puzzle field', {}],
    ['zero', { puzzle: 0 }],
    ['a negative integer', { puzzle: -1 }],
    ['a non-integer puzzle', { puzzle: 1.5 }],
    ['a string puzzle', { puzzle: '1' }],
    ['a null body', null],
    ['an array body', []],
  ])('returns 400 bad-request for %s', async (_name, body) => {
    const { app } = await setup();
    const res = await postJson(app, '/api/reveal', body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
  });

  it('returns 400 bad-request for a body that is not JSON', async () => {
    const { app } = await setup();
    const res = await app.request('/api/reveal', { method: 'POST', body: 'not json' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
  });
});

describe('POST /api/share', () => {
  it('AC-82, AC-83: ignores any client text, posts server-built text, and returns 200 ShareResponse', async () => {
    const { app, reddit } = await setup();
    await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });

    const res = await postJson(app, '/api/share', { puzzle: 1, text: 'spoofed client text' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ShareResponse;
    expect(body.status).toBe('posted');
    expect(body.commentId).toMatch(/^t1_/);
    expect(body.text).toContain('SignalCraft #1 · Par');
    expect(body.text).not.toContain('spoofed');
    expect(reddit.callsTo('commentAsPlayer')).toEqual([
      { method: 'commentAsPlayer', args: [POST, body.text] },
    ]);
  });

  it('AC-84: returns 502 comment-failed with text when posting the comment fails', async () => {
    const { app, reddit } = await setup();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });
    reddit.failWith('commentAsPlayer', new Error('declined'));

    const res = await postJson(app, '/api/share', { puzzle: 1 });
    expect(res.status).toBe(502);
    const body = (await res.json()) as ErrorResponse;
    expect(body.error).toBe('comment-failed');
    expect(body.text).toContain('SignalCraft #1 · Par');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('AC-85: returns 409 already-shared on repeat share of the same best, and allows sharing again after improving', async () => {
    const { app } = await setup();
    await postJson(app, '/api/solve', { puzzle: 1, placements: ABOVE_PAR });
    const first = await postJson(app, '/api/share', { puzzle: 1 });
    expect(first.status).toBe(200);
    expect(((await first.json()) as ShareResponse).text).toContain(`${puzzle.par + 1} parts`);

    const dup = await postJson(app, '/api/share', { puzzle: 1 });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as ErrorResponse).error).toBe('already-shared');

    await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });
    const improved = await postJson(app, '/api/share', { puzzle: 1 });
    expect(improved.status).toBe(200);
    expect(((await improved.json()) as ShareResponse).text).toContain(`${puzzle.par} parts`);
  });

  it('AC-86: returns 409 not-solved for unsolved or revealed puzzles', async () => {
    const { app } = await setup();
    const unsolved = await postJson(app, '/api/share', { puzzle: 1 });
    expect(unsolved.status).toBe(409);
    expect(((await unsolved.json()) as ErrorResponse).error).toBe('not-solved');

    await postJson(app, '/api/reveal', { puzzle: 1 });
    const revealed = await postJson(app, '/api/share', { puzzle: 1 });
    expect(revealed.status).toBe(409);
    expect(((await revealed.json()) as ErrorResponse).error).toBe('not-solved');
  });

  it('returns 401 logged-out without a user', async () => {
    const { app } = await setup(LOGGED_OUT);
    const res = await postJson(app, '/api/share', { puzzle: 1 });
    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorResponse).error).toBe('logged-out');
  });

  it('returns 400 wrong-puzzle when puzzle does not match the post', async () => {
    const { app } = await setup();
    const res = await postJson(app, '/api/share', { puzzle: 2 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('wrong-puzzle');
  });

  it('returns 404 unbound-post for an unbound post', async () => {
    const { app, setCtx } = await setup();
    setCtx({ ...LOGGED_IN, postId: 't3_other' });
    const res = await postJson(app, '/api/share', { puzzle: 1 });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorResponse).error).toBe('unbound-post');
  });

  it.each([
    ['a missing puzzle field', {}],
    ['zero', { puzzle: 0 }],
    ['a negative integer', { puzzle: -1 }],
    ['a non-integer puzzle', { puzzle: 1.5 }],
    ['a string puzzle', { puzzle: '1' }],
    ['a null body', null],
    ['an array body', []],
  ])('returns 400 bad-request for %s', async (_name, body) => {
    const { app } = await setup();
    const res = await postJson(app, '/api/share', body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
  });

  it('returns 400 bad-request for a body that is not JSON', async () => {
    const { app } = await setup();
    const res = await app.request('/api/share', { method: 'POST', body: 'not json' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
  });
});

describe('POST /api/flair', () => {
  it('AC-111, AC-112: sets flair on and off and returns FlairResponse', async () => {
    const { app, reddit } = await setup();
    await reddit.setFlairText('ada', 'Mod');
    await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });

    const onRes = await postJson(app, '/api/flair', { on: true });
    expect(onRes.status).toBe(200);
    expect((await onRes.json()) as FlairResponse).toEqual({ flair: 'on' });
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 1');

    const offRes = await postJson(app, '/api/flair', { on: false });
    expect(offRes.status).toBe(200);
    expect((await offRes.json()) as FlairResponse).toEqual({ flair: 'off' });
    expect(await reddit.currentFlair('ada')).toBe('Mod');
  });

  it('AC-81: returns { flair: "unavailable" } with 200 when flair cannot be set', async () => {
    const { app, reddit } = await setup();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    reddit.failWith('setFlairText', 'unavailable');

    const res = await postJson(app, '/api/flair', { on: true });
    expect(res.status).toBe(200);
    expect((await res.json()) as FlairResponse).toEqual({ flair: 'unavailable' });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('returns 401 logged-out without a user', async () => {
    const { app } = await setup(LOGGED_OUT);
    const res = await postJson(app, '/api/flair', { on: true });
    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorResponse).error).toBe('logged-out');
  });

  it.each([
    ['an empty object', {}],
    ['a string on value', { on: 'true' }],
    ['a numeric on value', { on: 1 }],
    ['a null body', null],
    ['an array body', []],
  ])('returns 400 bad-request for %s', async (_name, body) => {
    const { app } = await setup();
    const res = await postJson(app, '/api/flair', body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
  });

  it('returns 400 bad-request for a body that is not JSON', async () => {
    const { app } = await setup();
    const res = await app.request('/api/flair', { method: 'POST', body: 'not json' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBe('bad-request');
  });
});

describe('GET /api/game and /api/splash', () => {
  it('AC-18: the game body carries no solution data', async () => {
    const { app } = await setup();
    const res = await app.request('/api/game');
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as GameResponse;
    expect(body.puzzle.number).toBe(1);
    expect(keysAtAnyDepth(body.puzzle).filter((key) => /solution/i.test(key))).toEqual([]);
    expect(body.player?.revealedSolution).toBeNull();
    expect(body.player?.state).toBe('new');
    for (const placement of PAR_SOLUTION) {
      expect(text).not.toContain(JSON.stringify(placement));
    }
  });

  it('returns the game for a logged-out viewer with player null', async () => {
    const { app } = await setup(LOGGED_OUT);
    const body = (await (await app.request('/api/game')).json()) as GameResponse;
    expect(body.player).toBeNull();
  });

  it('returns 404 unbound-post for a post with no puzzle', async () => {
    const { app, setCtx } = await setup();
    setCtx({ ...LOGGED_IN, postId: 't3_other' });
    for (const path of ['/api/game', '/api/splash']) {
      const res = await app.request(path);
      expect(res.status).toBe(404);
      expect(((await res.json()) as ErrorResponse).error).toBe('unbound-post');
    }
  });

  it('returns the splash with the viewer best after a solve', async () => {
    const { app } = await setup();
    await postJson(app, '/api/solve', { puzzle: 1, placements: PAR_SOLUTION });
    const res = await app.request('/api/splash');
    expect(res.status).toBe(200);
    const body = (await res.json()) as SplashResponse;
    expect(body.puzzle.number).toBe(1);
    expect(body.me?.bestParts).toBe(puzzle.par);
  });
});

describe('POST /api/tutorial-done', () => {
  it('returns { ok: true } and the store keeps the flag', async () => {
    const { app, store } = await setup();
    const res = await postJson(app, '/api/tutorial-done', {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect((await store.playerView('u1', 1, 1)).tutorialDone).toBe(true);
  });

  it('AC-63: returns 401 logged-out without a user', async () => {
    const { app } = await setup(LOGGED_OUT);
    const res = await postJson(app, '/api/tutorial-done', {});
    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorResponse).error).toBe('logged-out');
  });
});

describe('error mapping', () => {
  function failingApp(error: unknown) {
    const boom = () => Promise.reject(error);
    const service: GameService = {
      game: boom,
      splash: boom,
      solve: boom,
      tutorialDone: boom,
      reveal: boom,
      share: boom,
      setFlair: boom,
    };
    return createApp({ service, readCtx: () => LOGGED_IN });
  }

  it('maps an unexpected error to 500 server-error without leaking its message', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = failingApp(new Error('redis password is hunter2'));
    const res = await app.request('/api/game');
    expect(res.status).toBe(500);
    const body = (await res.json()) as ErrorResponse;
    expect(body.error).toBe('server-error');
    expect(JSON.stringify(body)).not.toContain('hunter2');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('maps an error thrown while reading the request context to 500 server-error', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = createApp({
      service: {} as GameService,
      readCtx: () => {
        throw new Error('no context');
      },
    });
    const res = await app.request('/api/game');
    expect(res.status).toBe(500);
    expect(((await res.json()) as ErrorResponse).error).toBe('server-error');
    spy.mockRestore();
  });
});
