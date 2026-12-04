import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Hono } from 'hono';
import { getPuzzle, puzzleCount } from '../../shared/puzzles/library';
import { createApp } from '../app';
import { DAILY_CRON, DAILY_TASK_NAME, createDailyPoster } from '../daily/poster';
import { createGameService } from '../game/service';
import type { RequestCtx } from '../platform/context';
import { createFakeReddit } from '../platform/fake-reddit';
import type { JobInfo, JobScheduler } from '../platform/scheduler';
import { createMemoryRedis } from '../store/memory-redis';
import { createResultStore } from '../store/results';

const LAUNCH = '2026-12-08';
const CTX: RequestCtx = { userId: 'mod1', username: 'mod', subredditName: 'sub' };

function createFakeScheduler(initial: JobInfo[] = []) {
  const jobs = [...initial];
  const cancelled: string[] = [];
  const scheduler: JobScheduler = {
    async list() {
      return [...jobs];
    },
    async cancel(id) {
      const idx = jobs.findIndex((j) => j.id === id);
      if (idx !== -1) jobs.splice(idx, 1);
      cancelled.push(id);
    },
  };
  return { scheduler, jobs, cancelled };
}

function setup(now: string, initialJobs: JobInfo[] = []) {
  const redis = createMemoryRedis(() => new Date(now));
  const store = createResultStore(redis);
  const reddit = createFakeReddit();
  const fakeScheduler = createFakeScheduler(initialJobs);
  const clock = () => new Date(now);
  const poster = createDailyPoster({
    redis,
    store,
    reddit,
    scheduler: fakeScheduler.scheduler,
    clock,
    launch: LAUNCH,
  });
  const service = createGameService({ store, reddit, clock, launch: LAUNCH });
  const app = createApp({
    service,
    readCtx: () => CTX,
    internal: { poster, clock, launch: LAUNCH, readCtx: () => CTX },
  });
  return { app, store, reddit, ...fakeScheduler };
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

describe('POST /internal/scheduler/daily-post', () => {
  it('AC-67, AC-68: creates today\'s post, binds it, and returns 200 {}', async () => {
    const { app, store, reddit } = setup('2026-12-08T00:00:00Z');
    const res = await post(app, '/internal/scheduler/daily-post', { name: DAILY_TASK_NAME, data: undefined });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    const par = getPuzzle(1)?.par;
    expect(reddit.callsTo('createPuzzlePost')[0]?.args).toEqual([
      `SignalCraft #1 \u00b7 daily circuit puzzle \u00b7 Par ${par}`,
    ]);
    expect(await store.puzzleForPost('t3_fake1')).toBe(1);
  });

  it('AC-69: a second daily-post request for the same day creates no second post', async () => {
    const { app, reddit } = setup('2026-12-08T00:00:00Z');
    await post(app, '/internal/scheduler/daily-post', { name: DAILY_TASK_NAME });
    const second = await post(app, '/internal/scheduler/daily-post', { name: DAILY_TASK_NAME });

    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({});
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('AC-70: logs an error, creates nothing and returns 200 {} when no puzzle exists', async () => {
    const { app, reddit } = setup('2028-01-01T00:00:00Z');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const res = await post(app, '/internal/scheduler/daily-post', { name: DAILY_TASK_NAME });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({});
      expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('AC-71: an unrecognised task name cancels stale jobs, creates no post and returns 200 {}', async () => {
    const { app, reddit, jobs, cancelled } = setup('2026-12-08T00:00:00Z', [
      { id: 'keep', name: DAILY_TASK_NAME, cron: DAILY_CRON },
      { id: 'stale', name: 'old-cron-task', cron: DAILY_CRON },
    ]);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const res = await post(app, '/internal/scheduler/daily-post', { name: 'old-cron-task' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({});
      expect(cancelled).toEqual(['stale']);
      expect(jobs).toEqual([{ id: 'keep', name: DAILY_TASK_NAME, cron: DAILY_CRON }]);
      expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
    } finally {
      logged.mockRestore();
    }
  });

  it('returns 200 {} without posting when the payload is missing or malformed', async () => {
    const { app, reddit } = setup('2026-12-08T00:00:00Z');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      for (const body of [{}, { name: 123 }, { name: '' }, null]) {
        const res = await post(app, '/internal/scheduler/daily-post', body);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({});
      }
      const garbage = await app.request('/internal/scheduler/daily-post', {
        method: 'POST',
        body: 'not json',
      });
      expect(garbage.status).toBe(200);
      expect(await garbage.json()).toEqual({});
      expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
    } finally {
      logged.mockRestore();
    }
  });
});

describe('POST /internal/triggers/on-app-install and /on-app-upgrade', () => {
  it.each(['/internal/triggers/on-app-install', '/internal/triggers/on-app-upgrade'])(
    'AC-71: %s reconciles duplicate and stale jobs and ensures today\'s post when puzzle exists',
    async (endpoint) => {
      const { app, reddit, store, jobs, cancelled } = setup('2026-12-08T12:00:00Z', [
        { id: 'j1', name: DAILY_TASK_NAME, cron: DAILY_CRON },
        { id: 'j2', name: DAILY_TASK_NAME, cron: DAILY_CRON },
        { id: 'j3', name: 'removed-task', cron: DAILY_CRON },
      ]);

      const res = await post(app, endpoint, {});
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({});
      expect(cancelled).toEqual(['j2', 'j3']);
      expect(jobs).toEqual([{ id: 'j1', name: DAILY_TASK_NAME, cron: DAILY_CRON }]);
      expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
      expect(await store.puzzleForPost('t3_fake1')).toBe(1);

      // Re-running does not duplicate the post.
      const again = await post(app, endpoint, {});
      expect(again.status).toBe(200);
      expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
    },
  );

  it('reconciles jobs and skips posting without error when today has no puzzle', async () => {
    const { app, reddit, jobs } = setup('2026-12-01T12:00:00Z', [
      { id: 'j1', name: DAILY_TASK_NAME, cron: DAILY_CRON },
      { id: 'j2', name: 'old-task', cron: DAILY_CRON },
    ]);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const res = await post(app, '/internal/triggers/on-app-install', {});
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({});
      expect(jobs).toEqual([{ id: 'j1', name: DAILY_TASK_NAME, cron: DAILY_CRON }]);
      expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('devvit.json declares the daily-post scheduler task and lifecycle triggers matching the served routes', async () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../../devvit.json', import.meta.url), 'utf8'),
    ) as {
      scheduler?: { tasks?: Record<string, { endpoint: string; cron?: string }> };
      triggers?: { onAppInstall?: string; onAppUpgrade?: string };
    };

    expect(manifest.scheduler?.tasks?.[DAILY_TASK_NAME]).toEqual({
      endpoint: '/internal/scheduler/daily-post',
      cron: DAILY_CRON,
    });
    expect(manifest.triggers).toEqual({
      onAppInstall: '/internal/triggers/on-app-install',
      onAppUpgrade: '/internal/triggers/on-app-upgrade',
    });

    const { app } = setup('2026-12-08T00:00:00Z');
    const schedRes = await post(app, manifest.scheduler?.tasks?.[DAILY_TASK_NAME]?.endpoint ?? '', {
      name: DAILY_TASK_NAME,
    });
    expect(schedRes.status).toBe(200);
    expect((await post(app, manifest.triggers?.onAppInstall ?? '', {})).status).toBe(200);
    expect((await post(app, manifest.triggers?.onAppUpgrade ?? '', {})).status).toBe(200);
  });
});
