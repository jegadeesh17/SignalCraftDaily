import { getPuzzle } from '../../shared/puzzles/library';
import { puzzlePostTitle } from '../../shared/share';
import type { RedditActions } from '../platform/reddit';
import type { RedisLike } from '../store/redis-like';
import type { ResultStore } from '../store/results';

export type EnsureStatus = 'created' | 'exists' | 'in-progress' | 'no-puzzle';

export interface EnsureResult {
  status: EnsureStatus;
  postId?: string;
}

/** One post per puzzle number (AC-69). */
export interface DailyPoster {
  ensurePost(n: number): Promise<EnsureResult>;
}

export interface DailyPosterDeps {
  redis: RedisLike;
  store: ResultStore;
  reddit: RedditActions;
  clock: () => Date;
  launch: string;
}

/** How long a claim on a puzzle number lives if the claimer never finishes. */
const CLAIM_TTL_MS = 5 * 60_000;
const CLAIM_PREFIX = 'pending';

const dailyKey = (n: number): string => `daily:${n}`;
const isClaim = (value: string): boolean => value.startsWith(CLAIM_PREFIX);

/**
 * Creates the post for a puzzle number at most once (AC-69, ADR-0006).
 * `daily:{n}` holds a short-lived claim while a post is being made and the
 * post id afterwards.
 */
export function createDailyPoster(deps: DailyPosterDeps): DailyPoster {
  const { redis, store, reddit, clock } = deps;

  function outcomeOf(value: string | undefined): EnsureResult | null {
    if (value === undefined) return null;
    return isClaim(value) ? { status: 'in-progress' } : { status: 'exists', postId: value };
  }

  return {
    async ensurePost(n) {
      const puzzle = getPuzzle(n);
      if (puzzle === undefined) {
        console.error(`no puzzle ${n} in the library; no post created`);
        return { status: 'no-puzzle' };
      }

      const key = dailyKey(n);
      const seen = outcomeOf(await redis.get(key));
      if (seen !== null) return seen;

      // The result of a failed nx write is not documented, so the claim carries
      // a token of its own and the key is read back to see who won.
      const claim = `${CLAIM_PREFIX}:${crypto.randomUUID()}`;
      await redis.set(key, claim, {
        nx: true,
        expiration: new Date(clock().getTime() + CLAIM_TTL_MS),
      });
      const held = await redis.get(key);
      if (held !== claim) return outcomeOf(held) ?? { status: 'in-progress' };

      let postId: string;
      try {
        ({ postId } = await reddit.createPuzzlePost(puzzlePostTitle(n, puzzle.par)));
      } catch (error) {
        await redis.del(key);
        throw error;
      }

      // If binding fails the post exists but is unbound; the claim is left to
      // expire rather than released, so a retry cannot make a second post right away.
      await store.bindPost(postId, n);
      await redis.set(key, postId);
      return { status: 'created', postId };
    },
  };
}
