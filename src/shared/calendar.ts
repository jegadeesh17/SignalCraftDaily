/** The date puzzle #1 goes live (UTC). The single launch-date setting. */
export const LAUNCH_DATE = '2026-12-08';

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Milliseconds at 00:00 UTC of a `YYYY-MM-DD` date; throws on anything else. */
function dayStart(utcDate: string): number {
  const match = DATE_PATTERN.exec(utcDate);
  if (!match) throw new RangeError(`Not a YYYY-MM-DD date: ${utcDate}`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(year, month - 1, day);
  if (utcDate !== utcDateOf(new Date(ms))) {
    throw new RangeError(`Not a real calendar date: ${utcDate}`);
  }
  return ms;
}

/** The UTC calendar date of an instant, as `YYYY-MM-DD`. */
export function utcDateOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** AC-67: puzzle #N belongs to `launch + (N - 1)` days. Dates before launch give N < 1. */
export function puzzleNumberOn(utcDate: string, launch: string = LAUNCH_DATE): number {
  return Math.round((dayStart(utcDate) - dayStart(launch)) / DAY_MS) + 1;
}

/** The UTC date (`YYYY-MM-DD`) puzzle #N belongs to. */
export function dateOfPuzzle(n: number, launch: string = LAUNCH_DATE): string {
  if (!Number.isInteger(n)) throw new RangeError(`Puzzle number must be an integer: ${n}`);
  return utcDateOf(new Date(dayStart(launch) + (n - 1) * DAY_MS));
}

/** Difficulty by UTC weekday: Monday and Tuesday 1, Wednesday and Thursday 2, Friday to Sunday 3. */
export function expectedDifficulty(utcDate: string): 1 | 2 | 3 {
  const weekday = new Date(dayStart(utcDate)).getUTCDay(); // 0 = Sunday
  if (weekday === 1 || weekday === 2) return 1;
  if (weekday === 3 || weekday === 4) return 2;
  return 3;
}

/** The next 00:00 UTC strictly after `now`. */
export function nextPuzzleAt(now: Date): Date {
  return new Date(dayStart(utcDateOf(now)) + DAY_MS);
}
