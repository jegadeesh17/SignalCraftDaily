import { describe, expect, it } from 'vitest';
import type { Hono } from 'hono';
import { puzzleCount } from '../../shared/puzzles/library';
import { createApp } from '../app';
import { createDailyPoster } from '../daily/poster';
import { createGameService } from '../game/service';
import type { RequestCtx } from '../platform/context';
import { createFakeReddit } from '../platform/fake-reddit';
import { createMemoryRedis } from '../store/memory-redis';
import { createResultStore } from '../store/results';

const LAUNCH = '2026-12-08';
const CTX: RequestCtx = { userId: 'mod1', username: 'mod', subredditName: 'sub' };

function setup(now: string) {
  const redis = createMemoryRedis(() => new Date(now));
  const store = createResultStore(redis);
  const reddit = createFakeReddit();
  const clock = () => new Date(now);
  const poster = createDailyPoster({ redis, store, reddit, clock, launch: LAUNCH });
  const service = createGameService({ store, reddit, clock, launch: LAUNCH });
  const app = createApp({
    service,
    readCtx: () => CTX,
    internal: { poster, clock, launch: LAUNCH, readCtx: () => CTX },
  });
  return { app, store, reddit };
}

function post(app: Hono, path: string, body: unknown = {}) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function menuDefault(now: string): Promise<number> {
  const res = await post(setup(now).app, '/internal/menu/create-post');
  const body = (await res.json()) as {
    showForm: { form: { fields: { name: string; defaultValue: number }[] } };
  };
  return body.showForm.form.fields[0]?.defaultValue ?? Number.NaN;
}

describe('POST /internal/menu/create-post', () => {
  it('AC-72: returns a form wired to the declared form name, with the puzzle number field', async () => {
    const res = await post(setup('2026-12-09T10:00:00Z').app, '/internal/menu/create-post');
    const body = (await res.json()) as {
      showForm: { name: string; form: { fields: { type: string; name: string }[] } };
    };

    expect(res.status).toBe(200);
    expect(body.showForm.name).toBe('createPost');
    expect(body.showForm.form.fields[0]).toMatchObject({ type: 'number', name: 'puzzle' });
  });

  it('AC-72: defaults to the number of today, held to the library', async () => {
    expect(await menuDefault('2026-12-10T23:59:00Z')).toBe(3);
    expect(await menuDefault('2026-12-08T00:00:00Z')).toBe(1);
    expect(await menuDefault('2027-06-01T00:00:00Z')).toBe(puzzleCount());
  });

  it('AC-72: a date before launch defaults to puzzle 1', async () => {
    expect(await menuDefault('2026-11-01T12:00:00Z')).toBe(1);
  });
});

describe('POST /internal/form/create-post', () => {
  it('AC-72: creates a post bound to the chosen puzzle and navigates to it', async () => {
    const { app, store, reddit } = setup('2026-12-09T10:00:00Z');
    const res = await post(app, '/internal/form/create-post', { puzzle: 2 });
    const body = (await res.json()) as { navigateTo: string };

    expect(res.status).toBe(200);
    expect(body.navigateTo).toBe('https://www.reddit.com/r/sub/comments/fake1');
    expect(await store.puzzleForPost('t3_fake1')).toBe(2);
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('AC-69, AC-72: choosing a puzzle that already has a post opens it without a second post', async () => {
    const { app, reddit } = setup('2026-12-09T10:00:00Z');
    await post(app, '/internal/form/create-post', { puzzle: 2 });
    const res = await post(app, '/internal/form/create-post', { puzzle: 2 });
    const body = (await res.json()) as { navigateTo: string };

    expect(body.navigateTo).toBe('https://www.reddit.com/r/sub/comments/fake1');
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('tells the moderator when the puzzle does not exist and creates nothing', async () => {
    const { app, reddit } = setup('2026-12-09T10:00:00Z');
    const res = await post(app, '/internal/form/create-post', { puzzle: puzzleCount() + 1 });
    const body = (await res.json()) as { navigateTo?: string; showToast: { text: string } };

    expect(res.status).toBe(200);
    expect(body.navigateTo).toBeUndefined();
    expect(body.showToast.text).toContain('no puzzle');
    expect(reddit.calls).toHaveLength(0);
  });

  it('rejects a missing, malformed or non-positive number without calling Reddit', async () => {
    const { app, reddit } = setup('2026-12-09T10:00:00Z');
    for (const bad of [{}, { puzzle: 0 }, { puzzle: -1 }, { puzzle: 1.5 }, { puzzle: 'abc' }, { puzzle: null }, 'x']) {
      const res = await post(app, '/internal/form/create-post', bad);
      const body = (await res.json()) as { navigateTo?: string; showToast?: { text: string } };
      expect(res.status).toBe(200);
      expect(body.navigateTo).toBeUndefined();
      expect(body.showToast?.text).toContain('puzzle number');
    }
    const garbage = await app.request('/internal/form/create-post', { method: 'POST', body: 'not json' });
    expect(((await garbage.json()) as { navigateTo?: string }).navigateTo).toBeUndefined();
    expect(reddit.calls).toHaveLength(0);
  });

  it('reports a Reddit failure as a toast and leaves the puzzle open for a retry', async () => {
    const { app, reddit } = setup('2026-12-09T10:00:00Z');
    reddit.failWith('createPuzzlePost');
    const failed = (await (await post(app, '/internal/form/create-post', { puzzle: 1 })).json()) as {
      navigateTo?: string;
      showToast?: { text: string };
    };
    expect(failed.navigateTo).toBeUndefined();
    expect(failed.showToast?.text).toContain('Could not create');

    reddit.failWith('createPuzzlePost', null);
    const retry = (await (await post(app, '/internal/form/create-post', { puzzle: 1 })).json()) as {
      navigateTo?: string;
    };
    expect(retry.navigateTo).toBeDefined();
  });
});
