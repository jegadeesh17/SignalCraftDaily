import type { FlairChoice, PuzzleStats } from '../../shared/api';
import type { Placement } from '../../shared/engine';
import { nextBest, nextStreak, shownStreak, type Streak } from './progress';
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

export interface RevealOutcome {
  newlyRevealed: boolean;
  previousStreak: number;
  streak: number;
  streakChanged: boolean;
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
  prevFlair: string | null;
}

export type PrefUpdate =
  | { tutorialDone: true }
  | { flair: FlairChoice; prevFlair?: string | null };

/** The seam for everything stored about players and puzzles (ADR-0005, ADR-0010). */
export interface ResultStore {
  playerView(userId: string, puzzle: number, today: number): Promise<PlayerView>;
  recordSolve(userId: string, solve: VerifiedSolve): Promise<SolveOutcome>;
  recordReveal(userId: string, puzzle: number, onDay: boolean): Promise<RevealOutcome>;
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

/** What `u:{userId}:streak` holds. */
interface StreakRecord {
  v: 1;
  count: number;
  lastOnDay: number;
}

/** Another save held the per-player lock for every attempt, so nothing was written (ADR-0012). */
export class SaveBusyError extends Error {
  constructor(userId: string, puzzle: number) {
    super(`Could not take the save lock for ${userId} on puzzle ${String(puzzle)}`);
    this.name = 'SaveBusyError';
  }
}

/** The puzzle was already revealed, so it cannot be marked solved (AC-90). */
export class RevealedError extends Error {
  constructor(userId: string, puzzle: number) {
    super(`Puzzle ${String(puzzle)} is already revealed for ${userId}`);
    this.name = 'RevealedError';
  }
}

/** The puzzle was already solved, so it cannot be marked revealed. */
export class AlreadySolvedError extends Error {
  constructor(userId: string, puzzle: number) {
    super(`Puzzle ${String(puzzle)} is already solved for ${userId}`);
    this.name = 'AlreadySolvedError';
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
const streakKey = (userId: string) => `u:${userId}:streak`;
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

function requireInt(name: string, value: number): void {
  if (!Number.isInteger(value)) {
    throw new RangeError(`${name} must be a whole number, got ${String(value)}`);
  }
}

function parseStreak(key: string, raw: string): Streak {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Stored value at ${key} is not JSON`, { cause: error });
  }
  const obj = value as Partial<StreakRecord> | null;
  if (
    typeof obj !== 'object' ||
    obj === null ||
    obj.v !== 1 ||
    typeof obj.count !== 'number' ||
    !Number.isInteger(obj.count) ||
    obj.count < 0 ||
    typeof obj.lastOnDay !== 'number' ||
    !Number.isInteger(obj.lastOnDay) ||
    obj.lastOnDay < 0
  ) {
    throw new Error(`Stored value at ${key} has an unknown shape or version`);
  }
  return { count: obj.count, lastOnDay: obj.lastOnDay };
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

  const activeSaves = new Map<string, Set<Promise<unknown>>>();

  function trackSave<T>(userId: string, work: () => Promise<T>): Promise<T> {
    let set = activeSaves.get(userId);
    if (set === undefined) {
      set = new Set();
      activeSaves.set(userId, set);
    }
    const promise = work().finally(() => {
      set.delete(promise);
      if (set.size === 0) activeSaves.delete(userId);
    });
    set.add(promise);
    return promise;
  }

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

  async function withSaveLocks<T>(userId: string, puzzles: number[], work: () => Promise<T>): Promise<T> {
    const sorted = [...new Set(puzzles)].sort((a, b) => a - b);
    const run = sorted.reduceRight<() => Promise<T>>(
      (next, puzzle) => () => withSaveLock(userId, puzzle, next),
      work,
    );
    return run();
  }

  async function readRecord(userId: string, puzzle: number): Promise<PuzzleRecord | null> {
    const raw = await redis.hGet(puzzlesKey(userId), String(puzzle));
    return raw === undefined ? null : parseRecord(puzzlesKey(userId), String(puzzle), raw);
  }

  async function readStreak(userId: string): Promise<Streak | null> {
    const key = streakKey(userId);
    const raw = await redis.get(key);
    return raw === undefined ? null : parseStreak(key, raw);
  }

  async function writeStreak(userId: string, streak: Streak): Promise<void> {
    const payload: StreakRecord = { v: 1, count: streak.count, lastOnDay: streak.lastOnDay };
    await redis.set(streakKey(userId), JSON.stringify(payload));
  }

  return {
    async playerView(userId, puzzle, today) {
      requireId('userId', userId);
      requireCount('puzzle', puzzle);
      requireInt('today', today);
      const [record, prefs, streak] = await Promise.all([
        readRecord(userId, puzzle),
        redis.hGetAll(prefsKey(userId)),
        readStreak(userId),
      ]);
      const flair = FLAIR_CHOICES.find((choice) => choice === prefs.flair) ?? 'unset';
      return {
        state: record?.state ?? 'new',
        best: bestOf(record),
        // The game service attaches the library solution when state is 'revealed'.
        revealedSolution: null,
        sharedParts: record?.sharedParts ?? null,
        streak: shownStreak(streak, today),
        tutorialDone: prefs.tutorialDone === '1',
        flair,
        prevFlair: prefs.prevFlair ?? null,
      };
    },

    async recordSolve(userId, solve) {
      requireId('userId', userId);
      requireCount('puzzle', solve.puzzle);
      requireCount('partsUsed', solve.partsUsed);
      return trackSave(userId, () =>
        withSaveLock(userId, solve.puzzle, async () => {
          const record = await readRecord(userId, solve.puzzle);
          if (record !== null && record.state === 'revealed') {
            throw new RevealedError(userId, solve.puzzle);
          }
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
          const firstOnDay = solve.onDay && record === null;
          const currentStreak = await readStreak(userId);
          const { streak, changed: streakChanged } = nextStreak(
            currentStreak,
            solve.puzzle,
            firstOnDay,
          );
          if (streakChanged) {
            await writeStreak(userId, streak);
          }
          return {
            improved,
            best,
            streak: streak.count,
            streakChanged,
            firstOnDay,
          };
        }),
      );
    },

    async recordReveal(userId, puzzle, onDay) {
      requireId('userId', userId);
      requireCount('puzzle', puzzle);
      return trackSave(userId, () =>
        withSaveLock(userId, puzzle, async () => {
          const record = await readRecord(userId, puzzle);
          if (record !== null && record.state === 'solved') {
            throw new AlreadySolvedError(userId, puzzle);
          }
          const newlyRevealed = record === null;
          if (newlyRevealed) {
            const next: PuzzleRecord = {
              v: 1,
              state: 'revealed',
              bestParts: null,
              bestPlacements: null,
              firstSolvedAt: null,
              sharedParts: null,
            };
            await redis.hSet(puzzlesKey(userId), { [String(puzzle)]: JSON.stringify(next) });
          }
          const currentStreak = await readStreak(userId);
          const previousStreak = onDay
            ? shownStreak(currentStreak, puzzle)
            : (currentStreak?.count ?? 0);
          if (onDay) {
            if (currentStreak === null || currentStreak.count !== 0 || currentStreak.lastOnDay !== puzzle) {
              await writeStreak(userId, { count: 0, lastOnDay: puzzle });
            }
          }
          const streakChanged = onDay && previousStreak > 0;
          return {
            newlyRevealed,
            previousStreak,
            streak: onDay ? 0 : previousStreak,
            streakChanged,
          };
        }),
      );
    },

    async markShared(userId, puzzle, parts) {
      requireId('userId', userId);
      requireCount('puzzle', puzzle);
      requireCount('parts', parts);
      return trackSave(userId, () =>
        withSaveLock(userId, puzzle, async () => {
          const record = await readRecord(userId, puzzle);
          if (record === null || record.state !== 'solved') return;
          if (record.sharedParts === parts) return;
          const next: PuzzleRecord = { ...record, sharedParts: parts };
          await redis.hSet(puzzlesKey(userId), { [String(puzzle)]: JSON.stringify(next) });
        }),
      );
    },

    async stats(puzzle, par) {
      requireCount('puzzle', puzzle);
      requireCount('par', par);
      const solvers = await redis.zCard(bestKey(puzzle));
      if (solvers < 5) {
        return { solvers, atParPercent: null };
      }
      const atPar = await redis.zRange(bestKey(puzzle), '-inf', par, { by: 'score' });
      return { solvers, atParPercent: Math.min(100, Math.round((atPar.length / solvers) * 100)) };
    },

    async setPref(userId, pref) {
      requireId('userId', userId);
      return trackSave(userId, async () => {
        if ('tutorialDone' in pref) {
          await redis.hSet(prefsKey(userId), { tutorialDone: '1' });
          return;
        }
        if (!FLAIR_CHOICES.includes(pref.flair)) {
          throw new RangeError(`flair must be one of ${FLAIR_CHOICES.join(', ')}, got ${String(pref.flair)}`);
        }
        const fields: Record<string, string> = { flair: pref.flair };
        if (typeof pref.prevFlair === 'string') {
          fields.prevFlair = pref.prevFlair;
        }
        await redis.hSet(prefsKey(userId), fields);
        if (pref.prevFlair === null) {
          await redis.hDel(prefsKey(userId), ['prevFlair']);
        }
      });
    },

    async deleteUser(userId) {
      requireId('userId', userId);
      for (;;) {
        const pending = activeSaves.get(userId);
        if (pending !== undefined && pending.size > 0) {
          await Promise.allSettled([...pending]);
          continue;
        }
        const puzzles = await redis.hGetAll(puzzlesKey(userId));
        const puzzleNumbers = Object.keys(puzzles)
          .filter((field) => /^[1-9]\d*$/.test(field))
          .map(Number);

        let retry = false;
        await withSaveLocks(userId, puzzleNumbers, async () => {
          const stillPending = activeSaves.get(userId);
          if (stillPending !== undefined && stillPending.size > 0) {
            retry = true;
            return;
          }
          const latest = await redis.hGetAll(puzzlesKey(userId));
          const latestNumbers = Object.keys(latest)
            .filter((field) => /^[1-9]\d*$/.test(field))
            .map(Number);
          const held = new Set(puzzleNumbers);
          if (latestNumbers.some((n) => !held.has(n))) {
            retry = true;
            return;
          }
          for (const n of latestNumbers) {
            await redis.zRem(bestKey(n), [userId]);
          }
          await redis.del(puzzlesKey(userId), streakKey(userId), prefsKey(userId));
        });
        if (!retry) break;
      }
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
