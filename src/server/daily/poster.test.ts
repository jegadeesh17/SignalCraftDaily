import { describe, expect, it } from 'vitest';
import { getPuzzle, puzzleCount } from '../../shared/puzzles/library';
import { puzzlePostTitle } from '../../shared/share';
import { createFakeReddit } from '../platform/fake-reddit';
import { createMemoryRedis } from '../store/memory-redis';
import { createResultStore } from '../store/results';
import { createDailyPoster } from './poster';

const LAUNCH = '2026-12-08';
const MINUTE = 60_000;

function setup() {
  let now = new Date('2026-12-08T00:00:00Z');
  const redis = createMemoryRedis(() => now);
  const store = createResultStore(redis);
  const reddit = createFakeReddit();
  const poster = createDailyPoster({ redis, store, reddit, clock: () => now, launch: LAUNCH });
  return {
    redis,
    store,
    reddit,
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
