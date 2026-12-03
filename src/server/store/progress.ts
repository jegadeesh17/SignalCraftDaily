export interface Streak {
  count: number;
  lastOnDay: number;
}

/**
 * The best-only rule (AC-57, AC-58): a new result replaces the stored best only
 * when it uses strictly fewer parts. An equal or worse result, including the
 * same result submitted again (AC-54), keeps the stored best.
 */
export function nextBest<T extends { parts: number }>(
  current: T | null,
  candidate: T,
): { best: T; improved: boolean } {
  if (current === null || candidate.parts < current.parts) {
    return { best: candidate, improved: true };
  }
  return { best: current, improved: false };
}

/**
 * Streak update rule (AC-74, AC-75, AC-77, AC-54): on the first on-day solve of
 * puzzle #N, increments `count` if `lastOnDay === N - 1`, keeps unchanged if
 * `lastOnDay === N`, otherwise resets to `1`. Non-on-day solves leave it unchanged.
 */
export function nextStreak(
  current: Streak | null,
  puzzle: number,
  onDay: boolean,
): { streak: Streak; changed: boolean } {
  if (!Number.isInteger(puzzle) || puzzle < 1) {
    throw new RangeError(`puzzle must be a positive whole number, got ${String(puzzle)}`);
  }
  if (!onDay) {
    return { streak: current ?? { count: 0, lastOnDay: 0 }, changed: false };
  }
  if (current !== null && current.lastOnDay === puzzle) {
    return { streak: current, changed: false };
  }
  if (current !== null && current.lastOnDay === puzzle - 1) {
    return { streak: { count: current.count + 1, lastOnDay: puzzle }, changed: true };
  }
  return { streak: { count: 1, lastOnDay: puzzle }, changed: true };
}

/**
 * Display streak rule (AC-76): returns `0` when the last on-day activity is
 * older than yesterday (`lastOnDay < today - 1`), otherwise returns `count`.
 */
export function shownStreak(streak: Streak | null, today: number): number {
  if (!Number.isInteger(today)) {
    throw new RangeError(`today must be a whole number, got ${String(today)}`);
  }
  if (streak === null || streak.lastOnDay < today - 1) {
    return 0;
  }
  return streak.count;
}
