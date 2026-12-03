import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Hono } from 'hono';
import type {
  ErrorCode,
  FlairResponse,
  GameResponse,
  PuzzleRef,
  ShareResponse,
  SolveRequest,
  SolveResponse,
  SplashResponse,
} from '../../shared/api';
import type { PlacementIssue } from '../../shared/engine';
import { createApp } from '../app';
import { createGameService } from '../game/service';
import type { RequestCtx } from '../platform/context';
import { createFakeReddit } from '../platform/fake-reddit';
import { createMemoryRedis } from '../store/memory-redis';
import type { RedisLike } from '../store/redis-like';
import { createResultStore } from '../store/results';
import type { ResultStoreOptions } from '../store/results';

// The client's live HTTP adapter, run against the real Hono app. A fetch stub
// hands each same-origin request to `app.request`, so the request and response
// shapes are the server's own.
//
// The adapter is loaded at run time rather than imported: the server project
// cannot compile client sources (each project has its own rootDir), and the
// adapter has no compile-time dependency on the server. The interface below is
// the part of the adapter this suite uses.

type ApiFailure =
  | { kind: 'rejected'; code: ErrorCode; issues?: PlacementIssue[]; text?: string }
  | { kind: 'unavailable' };

interface LiveApi {
  splash(): Promise<SplashResponse>;
  game(): Promise<GameResponse>;
  solve(req: SolveRequest): Promise<SolveResponse>;
  tutorialDone(): Promise<void>;
  reveal(req: PuzzleRef): Promise<unknown>;
  share(req: PuzzleRef): Promise<ShareResponse>;
  setFlair(req: { on: boolean }): Promise<FlairResponse>;
}

async function loadLiveAdapter(): Promise<LiveApi> {
  const path = ['..', '..', 'client', 'api', 'http'].join('/');
  const mod = (await import(path)) as { createHttpApi: () => LiveApi };
  return mod.createHttpApi();
}

/** Solution of puzzle 1 (Par 3), written out so the client-side call is exact. */
const SOLUTION_1: SolveRequest['placements'] = [
  { row: 2, col: 1, part: 'splitter', orientation: 0 },
  { row: 5, col: 1, part: 'bend', orientation: 2 },
  { row: 5, col: 5, part: 'bend', orientation: 1 },
];

const LAUNCH = '2026-12-08';
const NOW = new Date('2026-12-08T10:00:00Z');
const POST = 't3_day1';
const ADA: RequestCtx = { userId: 't2_ada', username: 'ada', postId: POST, subredditName: 'test_sub' };
const LOGGED_OUT: RequestCtx = { postId: POST, subredditName: 'test_sub' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function harness(
  start: RequestCtx = ADA,
  redis: RedisLike = createMemoryRedis(() => NOW),
  storeOptions: ResultStoreOptions = {},
) {
  const store = createResultStore(redis, { now: () => NOW, ...storeOptions });
  await store.bindPost(POST, 1);
  const reddit = createFakeReddit();
  const service = createGameService({ store, reddit, clock: () => NOW, launch: LAUNCH });
  let current = start;
  const app: Hono = createApp({ service, readCtx: () => current });
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(app.request(String(input), init)),
  );
  return {
    api: await loadLiveAdapter(),
    reddit,
    viewAs: (next: RequestCtx) => {
      current = next;
    },
  };
}

async function failureOf(call: Promise<unknown>): Promise<ApiFailure> {
  try {
    await call;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'kind' in error) return error as ApiFailure;
    throw error;
  }
  throw new Error('expected the call to be rejected');
}

describe('reads through the live adapter and the app (AC-18, AC-19)', () => {
  it('the splash carries the puzzle the post is bound to and nothing else of the solution', async () => {
    const { api } = await harness();
    const splash = await api.splash();
    expect(splash.puzzle.number).toBe(1);
    expect(splash.puzzle.par).toBe(3);
    expect(Object.keys(splash.puzzle).sort()).toEqual(['difficulty', 'number', 'par', 'rows']);
    expect(splash.isArchive).toBe(false);
    expect(splash.me).toBeNull();
  });

  it('the game view of a new player carries the tray, no best and the tutorial flag unset', async () => {
    const { api } = await harness();
    const game = await api.game();
    expect(game.puzzle.tray).toEqual({ bend: 3, splitter: 1 });
    expect(game.player).toMatchObject({ state: 'new', tutorialDone: false, best: null, streak: 0 });
    expect(JSON.stringify(game)).not.toContain('"orientation"');
  });

  it('a logged-out viewer gets the splash and the game with player null', async () => {
    const { api } = await harness(LOGGED_OUT);
    expect((await api.splash()).puzzle.number).toBe(1);
    expect((await api.game()).player).toBeNull();
  });
});

describe('solve through the live adapter (AC-50, AC-51, AC-54, AC-55)', () => {
  it('a solve is stored once: the first returns improved, a repeat does not, and the splash then shows the rank', async () => {
    const { api } = await harness();
    const first = await api.solve({ puzzle: 1, placements: SOLUTION_1 });
    expect(first.improved).toBe(true);
    expect(first.best).toMatchObject({ parts: 3, rank: 'par' });
    expect(first.best.placements).toEqual(SOLUTION_1);

    const repeat = await api.solve({ puzzle: 1, placements: SOLUTION_1 });
    expect(repeat.improved).toBe(false);

    expect((await api.splash()).me).toEqual({ rank: 'par', bestParts: 3 });
  });

  it('a solve that does not solve rejects as rejected not-solved', async () => {
    const { api } = await harness();
    expect(await failureOf(api.solve({ puzzle: 1, placements: [] }))).toEqual({
      kind: 'rejected',
      code: 'not-solved',
    });
  });

  it('placements the rules reject reject as invalid-placements, with the issues kept', async () => {
    const { api } = await harness();
    // (0, 3) is a blocked cell on puzzle 1.
    expect(
      await failureOf(api.solve({ puzzle: 1, placements: [{ row: 0, col: 3, part: 'bend', orientation: 0 }] })),
    ).toEqual({
      kind: 'rejected',
      code: 'invalid-placements',
      issues: [{ index: 0, code: 'not-empty-cell' }],
    });
  });

  it('a request for another puzzle rejects as wrong-puzzle', async () => {
    const { api } = await harness();
    expect(await failureOf(api.solve({ puzzle: 2, placements: SOLUTION_1 }))).toEqual({
      kind: 'rejected',
      code: 'wrong-puzzle',
    });
  });

  it('a body the server cannot parse rejects as bad-request', async () => {
    const { api } = await harness();
    const malformed = { puzzle: '1', placements: [] } as unknown as SolveRequest;
    expect(await failureOf(api.solve(malformed))).toEqual({ kind: 'rejected', code: 'bad-request' });
  });

  it('a logged-out solve rejects as logged-out and nothing is stored', async () => {
    const { api, viewAs } = await harness(LOGGED_OUT);
    expect(await failureOf(api.solve({ puzzle: 1, placements: SOLUTION_1 }))).toEqual({
      kind: 'rejected',
      code: 'logged-out',
    });
    viewAs(ADA);
    expect((await api.game()).player?.state).toBe('new');
  });

  it('a post with no binding rejects as unbound-post', async () => {
    const { api, viewAs } = await harness();
    viewAs({ ...ADA, postId: 't3_unbound' });
    expect(await failureOf(api.splash())).toEqual({ kind: 'rejected', code: 'unbound-post' });
    expect(await failureOf(api.solve({ puzzle: 1, placements: SOLUTION_1 }))).toEqual({
      kind: 'rejected',
      code: 'unbound-post',
    });
  });
});

describe('tutorial flag through the live adapter (AC-27)', () => {
  it('tutorialDone resolves and the game view then reports the flag', async () => {
    const { api } = await harness();
    await expect(api.tutorialDone()).resolves.toBeUndefined();
    expect((await api.game()).player?.tutorialDone).toBe(true);
  });

  it('a logged-out tutorialDone rejects as logged-out', async () => {
    const { api } = await harness(LOGGED_OUT);
    expect(await failureOf(api.tutorialDone())).toEqual({ kind: 'rejected', code: 'logged-out' });
  });
});

describe('share through the live adapter (AC-82, AC-83, AC-84, AC-85, AC-86)', () => {
  it('posts a server-built share comment and rejects a repeat share for the same best', async () => {
    const { api, reddit } = await harness();
    expect(await failureOf(api.share({ puzzle: 1 }))).toEqual({ kind: 'rejected', code: 'not-solved' });

    await api.solve({ puzzle: 1, placements: SOLUTION_1 });
    const shared = await api.share({ puzzle: 1 });
    expect(shared.status).toBe('posted');
    expect(shared.commentId).toMatch(/^t1_/);
    expect(shared.text).toContain('SignalCraft #1 · Par');
    expect(reddit.callsTo('commentAsPlayer')).toEqual([
      { method: 'commentAsPlayer', args: [POST, shared.text] },
    ]);

    expect(await failureOf(api.share({ puzzle: 1 }))).toEqual({
      kind: 'rejected',
      code: 'already-shared',
    });
  });

  it('a 502 comment-failed response rejects with kind rejected and keeps the copy-box text', async () => {
    const { api, reddit } = await harness();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await api.solve({ puzzle: 1, placements: SOLUTION_1 });
    reddit.failWith('commentAsPlayer', new Error('declined'));

    const failure = await failureOf(api.share({ puzzle: 1 }));
    expect(failure.kind).toBe('rejected');
    expect(failure).toMatchObject({ kind: 'rejected', code: 'comment-failed' });
    if (failure.kind === 'rejected') {
      expect(failure.text).toContain('SignalCraft #1 · Par');
    }
    expect(logged).toHaveBeenCalled();
  });
});

describe('flair through the live adapter (AC-80, AC-111, AC-112, AC-81, AC-117)', () => {
  it('prompts with current flair after first on-day solve, sets streak flair on accept, and restores on off', async () => {
    const { api, reddit } = await harness();
    await reddit.setFlairText('ada', 'Cable wrangler');

    const solved = await api.solve({ puzzle: 1, placements: SOLUTION_1 });
    expect(solved.flairPrompt).toEqual({ currentFlair: 'Cable wrangler' });
    expect((await api.game()).player?.flairPrompt).toEqual({ currentFlair: 'Cable wrangler' });

    expect(await api.setFlair({ on: true })).toEqual({ flair: 'on' });
    expect(await reddit.currentFlair('ada')).toBe('SignalCraft streak 1');
    expect((await api.game()).player).toMatchObject({ flair: 'on', flairPrompt: null });

    expect(await api.setFlair({ on: false })).toEqual({ flair: 'off' });
    expect(await reddit.currentFlair('ada')).toBe('Cable wrangler');
  });

  it('suppresses own streak flair in prompt and maps subreddit flair failure to unavailable', async () => {
    const { api, reddit } = await harness();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await reddit.setFlairText('ada', 'SignalCraft streak 4');

    const solved = await api.solve({ puzzle: 1, placements: SOLUTION_1 });
    expect(solved.flairPrompt).toEqual({ currentFlair: null });

    reddit.failWith('setFlairText', 'unavailable');
    expect(await api.setFlair({ on: true })).toEqual({ flair: 'unavailable' });
    expect(logged).toHaveBeenCalled();
  });
});

describe('failures the app does not answer as a contract error', () => {
  it('a route that is not built yet rejects as rejected, not unavailable', async () => {
    const { api } = await harness();
    const prevFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) =>
      prevFetch('/api/unbuilt', init),
    );
    expect(await failureOf(api.setFlair({ on: true }))).toEqual({ kind: 'rejected', code: 'bad-request' });
  });

  it('a server error rejects as unavailable, so a save is retried (AC-52)', async () => {
    const inner = createMemoryRedis(() => NOW);
    const broken: RedisLike = {
      ...inner,
      hGet: () => Promise.reject(new Error('redis is down')),
      hGetAll: () => Promise.reject(new Error('redis is down')),
    };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { api } = await harness(ADA, broken);
    expect(await failureOf(api.solve({ puzzle: 1, placements: SOLUTION_1 }))).toEqual({ kind: 'unavailable' });
    expect(await failureOf(api.game())).toEqual({ kind: 'unavailable' });
    expect(logged).toHaveBeenCalled();
  });

  it('a busy save lock returns 503 and rejects as unavailable so the client retries it (AC-52, ADR-0012)', async () => {
    const redis = createMemoryRedis(() => NOW);
    await redis.set(`lock:${ADA.userId!}:1`, 'other-save', {
      nx: true,
      expiration: new Date(NOW.getTime() + 60_000),
    });
    const { api } = await harness(ADA, redis, { sleep: () => Promise.resolve() });
    expect(await failureOf(api.solve({ puzzle: 1, placements: SOLUTION_1 }))).toEqual({ kind: 'unavailable' });
    expect((await api.game()).player?.state).toBe('new');
  });
});

interface MockView {
  splash(): Promise<Record<string, unknown>>;
  game(): Promise<Record<string, unknown>>;
}

/** The prototype's mock API, which the UI tests run against, loaded the same way as the live adapter. */
async function loadMockApi(): Promise<MockView> {
  const path = ['..', '..', 'client', 'api', 'mock', 'index'].join('/');
  const mod = (await import(path)) as {
    createMockApiFromLocation: (search: string, deps: { sleep: () => Promise<void> }) => MockView;
  };
  return mod.createMockApiFromLocation('?latency=0&scenario=new', { sleep: () => Promise.resolve() });
}

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).sort() : [];
}

describe('the mock the UI tests run against has the live response shapes', () => {
  it('splash and game have the same keys at every level the client reads', async () => {
    const mock = await loadMockApi();
    const { api } = await harness();

    const liveSplash = (await api.splash()) as unknown as Record<string, unknown>;
    const mockSplash = await mock.splash();
    expect(keysOf(mockSplash)).toEqual(keysOf(liveSplash));
    expect(keysOf(mockSplash.puzzle)).toEqual(keysOf(liveSplash.puzzle));

    const liveGame = (await api.game()) as unknown as Record<string, unknown>;
    const mockGame = await mock.game();
    expect(keysOf(mockGame)).toEqual(keysOf(liveGame));
    expect(keysOf(mockGame.puzzle)).toEqual(keysOf(liveGame.puzzle));
    expect(keysOf(mockGame.player)).toEqual(keysOf(liveGame.player));
  });
});
