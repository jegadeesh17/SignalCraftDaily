import { describe, expect, it } from 'vitest';
import { nextBest, nextStreak, shownStreak } from './progress';

describe('nextBest', () => {
  it('treats the first solve as an improvement', () => {
    expect(nextBest(null, { parts: 3 })).toEqual({ best: { parts: 3 }, improved: true });
  });

  it('AC-57: replaces the best only when strictly fewer parts are used', () => {
    expect(nextBest({ parts: 3 }, { parts: 2 })).toEqual({ best: { parts: 2 }, improved: true });
  });

  it('AC-58, AC-54: keeps the best for equal or more parts', () => {
    const current = { parts: 3, tag: 'first' };
    expect(nextBest(current, { parts: 3, tag: 'second' })).toEqual({ best: current, improved: false });
    expect(nextBest(current, { parts: 4, tag: 'worse' })).toEqual({ best: current, improved: false });
  });
});

describe('nextStreak', () => {
  it('AC-75: starts at 1 on the first on-day solve with no prior streak', () => {
    expect(nextStreak(null, 5, true)).toEqual({
      streak: { count: 1, lastOnDay: 5 },
      changed: true,
    });
  });

  it('AC-74: increments when the previous on-day solve was puzzle N - 1', () => {
    expect(nextStreak({ count: 3, lastOnDay: 4 }, 5, true)).toEqual({
      streak: { count: 4, lastOnDay: 5 },
      changed: true,
    });
  });

  it('AC-75: resets to 1 when a day was missed (lastOnDay < N - 1)', () => {
    expect(nextStreak({ count: 5, lastOnDay: 3 }, 5, true)).toEqual({
      streak: { count: 1, lastOnDay: 5 },
      changed: true,
    });
  });

  it('AC-78: increments from 0 to 1 after an on-day reveal on the previous puzzle', () => {
    expect(nextStreak({ count: 0, lastOnDay: 4 }, 5, true)).toEqual({
      streak: { count: 1, lastOnDay: 5 },
      changed: true,
    });
  });

  it('AC-54, AC-77: leaves the streak unchanged when lastOnDay is already N', () => {
    const current = { count: 4, lastOnDay: 5 };
    expect(nextStreak(current, 5, true)).toEqual({ streak: current, changed: false });
  });

  it('AC-77: leaves the streak unchanged for a non-on-day solve', () => {
    const current = { count: 4, lastOnDay: 5 };
    expect(nextStreak(current, 2, false)).toEqual({ streak: current, changed: false });
    expect(nextStreak(null, 2, false)).toEqual({
      streak: { count: 0, lastOnDay: 0 },
      changed: false,
    });
  });

  it('rejects a puzzle number that is not a positive integer', () => {
    expect(() => nextStreak(null, 0, true)).toThrow(RangeError);
    expect(() => nextStreak(null, 1.5, true)).toThrow(RangeError);
  });
});

describe('shownStreak', () => {
  it('returns 0 when no streak has been stored', () => {
    expect(shownStreak(null, 5)).toBe(0);
  });

  it('returns count when the last on-day activity was today or yesterday', () => {
    expect(shownStreak({ count: 4, lastOnDay: 5 }, 5)).toBe(4);
    expect(shownStreak({ count: 4, lastOnDay: 4 }, 5)).toBe(4);
  });

  it('AC-76: returns 0 when the last on-day activity is older than yesterday', () => {
    expect(shownStreak({ count: 4, lastOnDay: 3 }, 5)).toBe(0);
  });

  it('AC-78: returns 0 when count is 0 after an on-day reveal', () => {
    expect(shownStreak({ count: 0, lastOnDay: 5 }, 5)).toBe(0);
  });

  it('rejects a non-integer day number', () => {
    expect(() => shownStreak(null, 1.5)).toThrow(RangeError);
  });
});
