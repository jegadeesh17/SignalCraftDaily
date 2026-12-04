import { describe, expect, it, vi } from 'vitest';
import { getPuzzle, puzzleCount } from '../../shared/puzzles/library';
import { puzzlePostTitle } from '../../shared/share';
import { createFakeReddit } from '../platform/fake-reddit';
import type { JobInfo, JobScheduler } from '../platform/scheduler';
import { createMemoryRedis } from '../store/memory-redis';
import { createResultStore } from '../store/results';
import { DAILY_CRON, DAILY_TASK_NAME, createDailyPoster } from './poster';

const LAUNCH = '2026-12-08';
const MINUTE = 60_000;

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

function setup(initialJobs: JobInfo[] = []) {
  let now = new Date('2026-12-08T00:00:00Z');
  const redis = createMemoryRedis(() => now);
  const store = createResultStore(redis);
  const reddit = createFakeReddit();
  const fakeScheduler = createFakeScheduler(initialJobs);
  const poster = createDailyPoster({
    redis,
    store,
    reddit,
    scheduler: fakeScheduler.scheduler,
    clock: () => now,
    launch: LAUNCH,
  });
  return {
    redis,
    store,
    reddit,
    ...fakeScheduler,
    poster,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

describe('ensurePost', () => {
  it('AC-69: a second call for the same puzzle returns "exists" and creates no second post', async () => {
    const { poster, reddit, store, redis } = setup();
    const first = await poster.ensurePost(1);
    const second = await poster.ensurePost(1);

    expect(first.status).toBe('created');
    expect(first.postId).toBe('t3_fake1');
    expect(second).toEqual({ status: 'exists', postId: 't3_fake1' });
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
    expect(await store.puzzleForPost('t3_fake1')).toBe(1);
    expect(await redis.get('daily:1')).toBe('t3_fake1');
  });

  it('AC-68: the post is titled with the puzzle label and Par', async () => {
    const { poster, reddit } = setup();
    const par = getPuzzle(2)?.par;
    if (par === undefined) throw new Error('puzzle 2 missing from the library');

    await poster.ensurePost(2);

    expect(reddit.callsTo('createPuzzlePost')[0]?.args).toEqual([puzzlePostTitle(2, par)]);
    expect(puzzlePostTitle(2, par)).toBe(`SignalCraft #2 \u00b7 daily circuit puzzle \u00b7 Par ${par}`);
  });

  it('AC-69: two simultaneous calls create one post', async () => {
    const { poster, reddit } = setup();
    const results = await Promise.all([poster.ensurePost(1), poster.ensurePost(1)]);

    expect(results.map((r) => r.status).sort()).toEqual(['created', 'in-progress']);
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('AC-69: a claim held by someone else returns "in-progress" and creates nothing', async () => {
    const { poster, reddit, redis } = setup();
    await redis.set('daily:1', 'pending', { nx: true });

    expect(await poster.ensurePost(1)).toEqual({ status: 'in-progress' });
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
  });

  it('releases the claim when creating the post fails, so a retry can post', async () => {
    const { poster, reddit, redis } = setup();
    reddit.failWith('createPuzzlePost');

    await expect(poster.ensurePost(1)).rejects.toThrow('createPuzzlePost failed');
    expect(await redis.get('daily:1')).toBeUndefined();

    reddit.failWith('createPuzzlePost', null);
    expect((await poster.ensurePost(1)).status).toBe('created');
  });

  it('AC-69: a claim held by another instance blocks for five minutes, then a retry can post', async () => {
    const { poster, reddit, redis, advance } = setup();
    // A claim written by another instance at the same moment.
    const now = new Date('2026-12-08T00:00:00Z');
    await redis.set('daily:1', 'pending:other', { nx: true, expiration: new Date(now.getTime() + 5 * MINUTE) });

    expect(await poster.ensurePost(1)).toEqual({ status: 'in-progress' });
    advance(5 * MINUTE + 1);
    expect((await poster.ensurePost(1)).status).toBe('created');
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('returns "no-puzzle" for a number with no puzzle and touches neither Reddit nor Redis', async () => {
    const { poster, reddit, redis } = setup();
    const missing = puzzleCount() + 1;

    for (const n of [missing, 0, -3, 1.5, Number.NaN]) {
      expect(await poster.ensurePost(n)).toEqual({ status: 'no-puzzle' });
    }
    expect(reddit.calls).toHaveLength(0);
    expect(await redis.get(`daily:${missing}`)).toBeUndefined();
  });

  it('AC-68: the binding is written once and survives a repeat call', async () => {
    const { poster, store } = setup();
    const { postId } = await poster.ensurePost(3);
    await poster.ensurePost(3);

    expect(postId).toBeDefined();
    expect(await store.puzzleForPost(postId as string)).toBe(3);
  });
});

describe('reconcileJobs', () => {
  it('AC-71: leaves exactly one daily-post job when duplicates and stale names exist', async () => {
    const { poster, jobs, cancelled } = setup([
      { id: 'job-1', name: DAILY_TASK_NAME, cron: DAILY_CRON },
      { id: 'job-stale', name: 'old-daily-job', cron: DAILY_CRON },
      { id: 'job-2', name: DAILY_TASK_NAME, cron: DAILY_CRON },
    ]);

    const result = await poster.reconcileJobs();

    expect(result).toEqual(['job-stale', 'job-2']);
    expect(cancelled).toEqual(['job-stale', 'job-2']);
    expect(jobs).toEqual([{ id: 'job-1', name: DAILY_TASK_NAME, cron: DAILY_CRON }]);
  });

  it('AC-71: cancels daily-post jobs whose cron does not match DAILY_CRON or has no cron', async () => {
    const { poster, jobs } = setup([
      { id: 'job-wrong-cron', name: DAILY_TASK_NAME, cron: '0 12 * * *' },
      { id: 'job-one-off', name: DAILY_TASK_NAME },
      { id: 'job-valid', name: DAILY_TASK_NAME, cron: DAILY_CRON },
    ]);

    const result = await poster.reconcileJobs();

    expect(result).toEqual(['job-wrong-cron', 'job-one-off']);
    expect(jobs).toEqual([{ id: 'job-valid', name: DAILY_TASK_NAME, cron: DAILY_CRON }]);
  });

  it('returns an empty list when only the single expected job or no jobs exist', async () => {
    const empty = setup([]);
    expect(await empty.poster.reconcileJobs()).toEqual([]);

    const single = setup([{ id: 'only', name: DAILY_TASK_NAME, cron: DAILY_CRON }]);
    expect(await single.poster.reconcileJobs()).toEqual([]);
    expect(single.jobs).toHaveLength(1);
  });

  it('continues cancelling remaining stale jobs if one cancel fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const redis = createMemoryRedis(() => new Date('2026-12-08T00:00:00Z'));
      const store = createResultStore(redis);
      const reddit = createFakeReddit();
      const jobs: JobInfo[] = [
        { id: 'keep', name: DAILY_TASK_NAME, cron: DAILY_CRON },
        { id: 'fail-cancel', name: 'stale-1', cron: DAILY_CRON },
        { id: 'ok-cancel', name: 'stale-2', cron: DAILY_CRON },
      ];
      const scheduler: JobScheduler = {
        list: async () => [...jobs],
        cancel: async (id) => {
          if (id === 'fail-cancel') throw new Error('cancel failed');
          const idx = jobs.findIndex((j) => j.id === id);
          if (idx !== -1) jobs.splice(idx, 1);
        },
      };
      const poster = createDailyPoster({
        redis,
        store,
        reddit,
        scheduler,
        clock: () => new Date('2026-12-08T00:00:00Z'),
        launch: LAUNCH,
      });

      const cancelled = await poster.reconcileJobs();
      expect(cancelled).toEqual(['ok-cancel']);
      expect(jobs.map((j) => j.id)).toEqual(['keep', 'fail-cancel']);
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });
});

describe('runDaily', () => {
  it('AC-67, AC-68: posts #1 at launch midnight, #1 when rounded from 23:59:40Z, and #2 next day with title and binding', async () => {
    const { poster, reddit, store } = setup();

    await poster.runDaily(new Date('2026-12-07T23:59:40Z'));
    const p1 = getPuzzle(1);
    if (p1 === undefined) throw new Error('puzzle 1 missing');
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
    expect(reddit.callsTo('createPuzzlePost')[0]?.args).toEqual([puzzlePostTitle(1, p1.par)]);
    expect(await store.puzzleForPost('t3_fake1')).toBe(1);

    // AC-69: exact launch midnight for the same puzzle creates no second post.
    await poster.runDaily(new Date('2026-12-08T00:00:00Z'));
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);

    // Next UTC day posts #2.
    await poster.runDaily(new Date('2026-12-09T00:00:00Z'));
    const p2 = getPuzzle(2);
    if (p2 === undefined) throw new Error('puzzle 2 missing');
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(2);
    expect(reddit.callsTo('createPuzzlePost')[1]?.args).toEqual([puzzlePostTitle(2, p2.par)]);
    expect(await store.puzzleForPost('t3_fake2')).toBe(2);
  });

  it('AC-67, AC-70: 23:59:20Z before launch rounds down to prior day (no-puzzle), logs error and resolves', async () => {
    const { poster, reddit } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await expect(poster.runDaily(new Date('2026-12-07T23:59:20Z'))).resolves.toBeUndefined();
      expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('AC-70: logs an error and resolves when no puzzle exists past the library end', async () => {
    const { poster, reddit } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await expect(poster.runDaily(new Date('2028-01-01T00:00:00Z'))).resolves.toBeUndefined();
      expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('AC-71: reconciles duplicate jobs before posting on daily run', async () => {
    const { poster, jobs, reddit } = setup([
      { id: 'j1', name: DAILY_TASK_NAME, cron: DAILY_CRON },
      { id: 'j2', name: DAILY_TASK_NAME, cron: DAILY_CRON },
      { id: 'j3', name: 'stale', cron: DAILY_CRON },
    ]);

    await poster.runDaily(new Date('2026-12-08T00:00:00Z'));

    expect(jobs).toEqual([{ id: 'j1', name: DAILY_TASK_NAME, cron: DAILY_CRON }]);
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('never throws on an invalid Date or Reddit/scheduler failure', async () => {
    const { poster, reddit } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await expect(poster.runDaily(new Date('not-a-date'))).resolves.toBeUndefined();
      reddit.failWith('createPuzzlePost');
      await expect(poster.runDaily(new Date('2026-12-08T00:00:00Z'))).resolves.toBeUndefined();
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });
});
