import type { FlairChoice, PuzzleStats } from '../../shared/api';
import type { Placement } from '../../shared/engine';
import { nextBest } from './progress';
import type { RedisLike } from './redis-like';

/** The stored best for one puzzle. It holds no rank: rank is derived from Par (ADR-0011). */
export interface StoredBest {
  parts: number;
  placements: Placement[];
}

/** A solve the game service has already replayed and judged. */
export interface VerifiedSolve {
  puzzle: number;
  par: number;
  partsUsed: number;
  placements: Placement[];
  onDay: boolean;
  at: Date;
}

export interface SolveOutcome {
  improved: boolean;
  best: StoredBest;
  streak: number;
  streakChanged: boolean;
  firstOnDay: boolean;
}

export interface PlayerView {
  state: 'new' | 'solved' | 'revealed';
  best: StoredBest | null;
  revealedSolution: Placement[] | null;
  sharedParts: number | null;
  /** The streak to show: 0 after a missed day (AC-76). */
  streak: number;
  tutorialDone: boolean;
  flair: FlairChoice;
}

export type PrefUpdate = { tutorialDone: true } | { flair: FlairChoice };

/** The seam for everything stored about players and puzzles (ADR-0005, ADR-0010). */
export interface ResultStore {
  playerView(userId: string, puzzle: number, today: number): Promise<PlayerView>;
  recordSolve(userId: string, solve: VerifiedSolve): Promise<SolveOutcome>;
  recordReveal(userId: string, puzzle: number, onDay: boolean): Promise<void>;
  markShared(userId: string, puzzle: number, parts: number): Promise<void>;
  stats(puzzle: number, par: number): Promise<PuzzleStats>;
  setPref(userId: string, pref: PrefUpdate): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  /** Write-once: a second bind keeps the first number (AC-68). */
  bindPost(postId: string, puzzle: number): Promise<void>;
  /** Null when the post has no binding, so it is not a puzzle post. */
  puzzleForPost(postId: string): Promise<number | null>;
}

const FLAIR_CHOICES: readonly FlairChoice[] = ['unset', 'on', 'off', 'unavailable'];

/** What `u:{userId}:puzzles` holds for one puzzle. */
interface PuzzleRecord {
  v: 1;
  state: 'solved' | 'revealed';
  bestParts: number | null;
  bestPlacements: Placement[] | null;
  firstSolvedAt: string | null;
  sharedParts: number | null;
}

/** Another save held the per-player lock for every attempt, so nothing was written (ADR-0012). */
export class SaveBusyError extends Error {
  constructor(userId: string, puzzle: number) {
    super(`Could not take the save lock for ${userId} on puzzle ${String(puzzle)}`);
    this.name = 'SaveBusyError';
  }
}

/** Hooks that let tests hold, skip and expire the save lock without real waiting. */
export interface ResultStoreOptions {
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  newToken?: () => string;
}

/** The lock disappears by itself after this long, so a crashed save cannot block forever. */
const LOCK_TTL_MS = 5000;
/** Waits between the up-to-5 attempts to take the lock; each gets up to LOCK_JITTER_MS more. */
const LOCK_WAITS_MS: readonly number[] = [50, 100, 200, 400];
const LOCK_JITTER_MS = 25;

const puzzlesKey = (userId: string) => `u:${userId}:puzzles`;
const prefsKey = (userId: string) => `u:${userId}:prefs`;
const bestKey = (puzzle: number) => `p:${puzzle}:best`;
const lockKey = (userId: string, puzzle: number) => `lock:${userId}:${String(puzzle)}`;
const postKey = (postId: string) => `post:${postId}`;

function requireId(name: string, value: string): void {
  if (value === '') throw new RangeError(`${name} must not be empty`);
}

function requireCount(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive whole number, got ${String(value)}`);
  }
}

function parseRecord(key: string, field: string, raw: string): PuzzleRecord {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Stored value at ${key} field ${field} is not JSON`, { cause: error });
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    (value as { v?: unknown }).v !== 1 ||
    ((value as { state?: unknown }).state !== 'solved' &&
      (value as { state?: unknown }).state !== 'revealed')
  ) {
    throw new Error(`Stored value at ${key} field ${field} has an unknown shape or version`);
  }
  return value as PuzzleRecord;
}

function bestOf(record: PuzzleRecord | null): StoredBest | null {
  if (
    record === null ||
    record.state !== 'solved' ||
    record.bestParts === null ||
    record.bestPlacements === null
  ) {
    return null;
  }
  return { parts: record.bestParts, placements: record.bestPlacements };
}

export function createResultStore(redis: RedisLike, options: ResultStoreOptions = {}): ResultStore {
  const now = options.now ?? (() => new Date());
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const newToken = options.newToken ?? (() => globalThis.crypto.randomUUID());

  /**
   * Runs `work` while holding the player's lock for one puzzle (ADR-0012). What a
   * failed `set nx` returns is not documented, so ownership is confirmed by
   * reading the token back. Release is read-then-delete: it removes the lock
   * only while it still holds our token.
   */
  async function withSaveLock<T>(userId: string, puzzle: number, work: () => Promise<T>): Promise<T> {
    const key = lockKey(userId, puzzle);
    const token = newToken();
    let held = false;
    for (let attempt = 0; attempt <= LOCK_WAITS_MS.length && !held; attempt += 1) {
      if (attempt > 0) {
        const wait = (LOCK_WAITS_MS[attempt - 1] ?? 0) + Math.floor(Math.random() * (LOCK_JITTER_MS + 1));
        await sleep(wait);
      }
      await redis.set(key, token, { nx: true, expiration: new Date(now().getTime() + LOCK_TTL_MS) });
      held = (await redis.get(key)) === token;
    }
    if (!held) throw new SaveBusyError(userId, puzzle);
    try {
      return await work();
    } finally {
      if ((await redis.get(key)) === token) await redis.del(key);
    }
  }

  async function readRecord(userId: string, puzzle: number): Promise<PuzzleRecord | null> {
    const raw = await redis.hGet(puzzlesKey(userId), String(puzzle));
    return raw === undefined ? null : parseRecord(puzzlesKey(userId), String(puzzle), raw);
  }

  return {
    async playerView(userId, puzzle) {
      const [record, prefs] = await Promise.all([
        readRecord(userId, puzzle),
        redis.hGetAll(prefsKey(userId)),
      ]);
      const flair = FLAIR_CHOICES.find((choice) => choice === prefs.flair) ?? 'unset';
      return {
        state: record?.state ?? 'new',
        best: bestOf(record),
        revealedSolution: null, // TODO(M2): reveal stores the solution
        sharedParts: record?.sharedParts ?? null,
        streak: 0, // TODO(M2): streak arithmetic
        tutorialDone: prefs.tutorialDone === '1',
        flair,
      };
    },

    async recordSolve(userId, solve) {
      requireId('userId', userId);
      requireCount('puzzle', solve.puzzle);
      requireCount('partsUsed', solve.partsUsed);
      return withSaveLock(userId, solve.puzzle, async () => {
        const record = await readRecord(userId, solve.puzzle);
        const current = bestOf(record);
        const candidate: StoredBest = { parts: solve.partsUsed, placements: solve.placements };
        const { best, improved } = nextBest(current, candidate);
        if (improved) {
          const next: PuzzleRecord = {
            v: 1,
            state: 'solved',
            bestParts: best.parts,
            bestPlacements: best.placements,
            firstSolvedAt: record?.firstSolvedAt ?? solve.at.toISOString(),
            sharedParts: record?.sharedParts ?? null,
          };
          await redis.hSet(puzzlesKey(userId), { [String(solve.puzzle)]: JSON.stringify(next) });
        }
        // The stats score only moves to a better count: write it when missing or worse
        // than the kept best, which also repairs a save that stopped after the hash write.
        const score = await redis.zScore(bestKey(solve.puzzle), userId);
        if (score === undefined || score > best.parts) {
          await redis.zAdd(bestKey(solve.puzzle), { member: userId, score: best.parts });
        }
        return {
          improved,
          best,
          streak: 0, // TODO(M2): streak arithmetic
          streakChanged: false,
          firstOnDay: solve.onDay && record === null,
        };
      });
    },

    async recordReveal() {
      // TODO(M2): store the revealed solution and apply the on-day streak rule.
    },

    async markShared() {
      // TODO(M2): store the shared part count.
    },

    async stats(puzzle) {
      // TODO(M2): at-or-under-Par percentage.
      return { solvers: await redis.zCard(bestKey(puzzle)), atParPercent: null };
    },

    async setPref(userId, pref) {
      requireId('userId', userId);
      if ('tutorialDone' in pref) {
        await redis.hSet(prefsKey(userId), { tutorialDone: '1' });
      } else {
        await redis.hSet(prefsKey(userId), { flair: pref.flair });
      }
    },

    async deleteUser() {
      // TODO(M2): remove the user from every p:{n}:best and delete the u: keys.
    },

    async bindPost(postId, puzzle) {
      requireId('postId', postId);
      requireCount('puzzle', puzzle);
      // The result of a failed nx write is not documented, so it is ignored:
      // the first binding stays, and a repeat call changes nothing.
      await redis.set(postKey(postId), String(puzzle), { nx: true });
    },

    async puzzleForPost(postId) {
      const raw = await redis.get(postKey(postId));
      if (raw === undefined) return null;
      if (!/^[1-9]\d*$/.test(raw)) {
        throw new Error(`Stored value at ${postKey(postId)} is not a puzzle number`);
      }
      return Number(raw);
    },
  };
}
