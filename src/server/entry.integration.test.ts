import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { serve } from '@hono/node-server';
import type { GameResponse, SolveResponse, SplashResponse } from '../shared/api';
import { getPuzzle } from '../shared/puzzles/library';
import { createResultStore } from './store/results';
import type { RedisLike } from './store/redis-like';

// Only the Devvit SDK is replaced. The entry point's own composition (store,
// service, poster, live Reddit adapter, request context) runs as in production,
// over an in-memory Redis. The SDK import is kept out of this file: only the
// entry point and the platform adapters may import it.
const platform = vi.hoisted(() => ({
  context: {
    subredditName: 'test_sub',
    userId: undefined as string | undefined,
    username: undefined as string | undefined,
    postId: undefined as string | undefined,
  },
  redis: undefined as RedisLike | undefined,
  submitCustomPost: vi.fn(async (_input: { title: string }) => ({ id: 't3_live2' })),
  listJobs: vi.fn(async () => [] as Array<{ id: string; name: string; cron?: string }>),
  cancelJob: vi.fn(async (_id: string) => undefined),
}));

vi.mock('@devvit/web/server', async () => {
  const { createMemoryRedis } = await import('./store/memory-redis');
  platform.redis = createMemoryRedis();
  return {
    context: platform.context,
    redis: platform.redis,
    reddit: { submitCustomPost: platform.submitCustomPost },
    scheduler: { listJobs: platform.listJobs, cancelJob: platform.cancelJob },
    createServer: vi.fn(),
    getServerPort: vi.fn(() => 3000),
  };
});

vi.mock('@hono/node-server', () => ({ serve: vi.fn() }));

type MutableContext = {
  subredditName: string;
  userId: string | undefined;
  username: string | undefined;
  postId: string | undefined;
};

interface ServeOptions {
  fetch: (request: Request) => Response | Promise<Response>;
  port: number;
}

const ctx = platform.context as MutableContext;

let serveOptions: ServeOptions;

beforeAll(async () => {
  await import('./index');
  const options = vi.mocked(serve).mock.calls[0]?.[0] as unknown as ServeOptions | undefined;
  if (options === undefined) throw new Error('the entry point did not start a server');
  serveOptions = options;
});

beforeEach(() => {
  ctx.userId = undefined;
  ctx.username = undefined;
  ctx.postId = undefined;
  ctx.subredditName = 'test_sub';
});

function call(path: string, init?: { method?: string; body?: unknown }): Promise<Response> {
  const headers = { 'content-type': 'application/json' };
  return Promise.resolve(
    serveOptions.fetch(
      new Request(`http://localhost${path}`, {
        method: init?.method ?? 'GET',
        headers,
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      }),
    ),
  );
}

function platformRedis(): RedisLike {
  if (platform.redis === undefined) throw new Error('the SDK mock was not loaded');
  return platform.redis;
}

const solution = (n: number) => {
  const puzzle = getPuzzle(n);
  if (puzzle === undefined) throw new Error(`puzzle ${n} is missing from the library`);
  return puzzle;
};

describe('the entry point composes the app over the platform adapters', () => {
  it('serves on the platform port and answers the splash for a post bound through the platform Redis', async () => {
    expect(serveOptions.port).toBe(3000);
    await createResultStore(platformRedis()).bindPost('t3_live1', 1);
    ctx.postId = 't3_live1';

    const res = await call('/api/splash');
    expect(res.status).toBe(200);
    const body = (await res.json()) as SplashResponse;
    expect(body.puzzle.number).toBe(1);
    expect(body.puzzle.par).toBe(solution(1).par);
  });

  it('a logged-in solve is stored in the platform Redis and read back by the game view', async () => {
    await createResultStore(platformRedis()).bindPost('t3_live1', 1);
    ctx.postId = 't3_live1';
    ctx.userId = 't2_ada';
    ctx.username = 'ada';

    const solved = await call('/api/solve', {
      method: 'POST',
      body: { puzzle: 1, placements: solution(1).solution },
    });
    expect(solved.status).toBe(200);
    expect(((await solved.json()) as SolveResponse).best.rank).toBe('par');

    const stored = await createResultStore(platformRedis()).playerView('t2_ada', 1, 1);
    expect(stored.state).toBe('solved');

    const game = (await (await call('/api/game')).json()) as GameResponse;
    expect(game.player?.best?.parts).toBe(solution(1).par);
  });

  it('the moderator menu and form create a post through the live Reddit adapter, bind it and open it', async () => {
    const menu = await call('/internal/menu/create-post', { method: 'POST', body: {} });
    expect(menu.status).toBe(200);
    const form = (await menu.json()) as { showForm: { name: string } };
    expect(form.showForm.name).toBe('createPost');

    const created = await call('/internal/form/create-post', { method: 'POST', body: { puzzle: 2 } });
    expect(created.status).toBe(200);
    const body = (await created.json()) as { navigateTo?: string };
    expect(body.navigateTo).toBe('https://www.reddit.com/r/test_sub/comments/live2');

    const title = `SignalCraft #2 · daily circuit puzzle · Par ${solution(2).par}`;
    expect(platform.submitCustomPost.mock.calls.at(-1)?.[0]).toEqual({ title });

    ctx.postId = 't3_live2';
    const splash = (await (await call('/api/splash')).json()) as SplashResponse;
    expect(splash.puzzle.number).toBe(2);
  });

  it('an unknown route is a 404 from the app, not a crash', async () => {
    const res = await call('/api/no-such-route', { method: 'POST', body: { puzzle: 1 } });
    expect(res.status).toBe(404);
  });

  it('the lifecycle trigger reconciles scheduled jobs through the live JobScheduler adapter', async () => {
    platform.listJobs.mockResolvedValueOnce([
      { id: 'job-keep', name: 'daily-post', cron: '0 0 * * *' },
      { id: 'job-dup', name: 'daily-post', cron: '0 0 * * *' },
      { id: 'job-old', name: 'legacy-job', cron: '0 0 * * *' },
    ]);

    const res = await call('/internal/triggers/on-app-install', { method: 'POST', body: {} });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(platform.cancelJob.mock.calls.map((c) => c[0])).toEqual(['job-dup', 'job-old']);
  });
});
