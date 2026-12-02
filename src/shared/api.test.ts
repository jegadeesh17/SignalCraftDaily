import { describe, expect, it } from 'vitest';
import { isFlairRequest, isPuzzleRef, isSolveRequest, MAX_PLACEMENTS } from './api';

const placement = { row: 1, col: 2, part: 'bend', orientation: 3 };

describe('request guards', () => {
  it('accepts a well-formed solve request', () => {
    expect(isSolveRequest({ puzzle: 3, placements: [placement] })).toBe(true);
    expect(isSolveRequest({ puzzle: 3, placements: [] })).toBe(true);
  });

  it('rejects solve requests with a bad puzzle number, missing or oversized placements', () => {
    expect(isSolveRequest(null)).toBe(false);
    expect(isSolveRequest({ placements: [] })).toBe(false);
    expect(isSolveRequest({ puzzle: 0, placements: [] })).toBe(false);
    expect(isSolveRequest({ puzzle: 1.5, placements: [] })).toBe(false);
    expect(isSolveRequest({ puzzle: 1 })).toBe(false);
    expect(isSolveRequest({ puzzle: 1, placements: 'x' })).toBe(false);
    expect(isSolveRequest({ puzzle: 1, placements: [{ row: 1 }] })).toBe(false);
    expect(
      isSolveRequest({ puzzle: 1, placements: Array.from({ length: MAX_PLACEMENTS + 1 }, () => placement) })
    ).toBe(false);
  });

  it('checks puzzle references and flair requests', () => {
    expect(isPuzzleRef({ puzzle: 2 })).toBe(true);
    expect(isPuzzleRef({ puzzle: '2' })).toBe(false);
    expect(isFlairRequest({ on: false })).toBe(true);
    expect(isFlairRequest({ on: 'yes' })).toBe(false);
    expect(isFlairRequest([])).toBe(false);
  });
});
