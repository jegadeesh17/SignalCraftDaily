import { describe, expect, it } from 'vitest';
import {
  dateOfPuzzle,
  expectedDifficulty,
  LAUNCH_DATE,
  nextPuzzleAt,
  puzzleNumberOn,
  utcDateOf,
} from './calendar';

describe('calendar', () => {
  it('AC-67: puzzle #N belongs to the launch date plus N - 1 days', () => {
    expect(LAUNCH_DATE).toBe('2026-12-08');
    expect(puzzleNumberOn('2026-12-08')).toBe(1);
    expect(puzzleNumberOn('2026-12-28')).toBe(21);
    expect(puzzleNumberOn('2026-12-07')).toBe(0);
    expect(dateOfPuzzle(1)).toBe('2026-12-08');
    expect(dateOfPuzzle(21)).toBe('2026-12-28');
    expect(dateOfPuzzle(25)).toBe('2027-01-01');
  });

  it('round-trips number and date across a month and a year boundary', () => {
    for (const n of [1, 9, 24, 60]) expect(puzzleNumberOn(dateOfPuzzle(n))).toBe(n);
  });

  it('takes the launch date as an argument', () => {
    expect(puzzleNumberOn('2027-01-03', '2027-01-01')).toBe(3);
    expect(dateOfPuzzle(3, '2027-01-01')).toBe('2027-01-03');
  });

  it('rejects malformed and impossible dates', () => {
    expect(() => puzzleNumberOn('12/08/2026')).toThrow(RangeError);
    expect(() => puzzleNumberOn('2026-02-30')).toThrow(RangeError);
    expect(() => dateOfPuzzle(1.5)).toThrow(RangeError);
  });

  it('uses the UTC date of an instant, whatever the offset', () => {
    expect(utcDateOf(new Date('2026-12-08T23:59:59.999Z'))).toBe('2026-12-08');
    expect(utcDateOf(new Date('2026-12-09T00:00:00+02:00'))).toBe('2026-12-08');
  });

  it('AC-17: difficulty by weekday is 1 on Monday and Tuesday, 2 on Wednesday and Thursday, 3 from Friday', () => {
    // 2026-12-07 is a Monday.
    const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
    expect(days.map(expectedDifficulty)).toEqual([1, 1, 2, 2, 3, 3, 3]);
  });

  it('nextPuzzleAt is the next 00:00 UTC, also exactly at midnight', () => {
    expect(nextPuzzleAt(new Date('2026-12-08T13:30:00Z')).toISOString()).toBe('2026-12-09T00:00:00.000Z');
    expect(nextPuzzleAt(new Date('2026-12-08T00:00:00Z')).toISOString()).toBe('2026-12-09T00:00:00.000Z');
    expect(nextPuzzleAt(new Date('2026-12-31T23:59:59Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});
