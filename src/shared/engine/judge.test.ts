import { describe, expect, it } from 'vitest';
import { judge, rankFor } from './judge';
import { put } from './testing';
import type { PlayablePuzzle } from './types';

// Bridges on cells off the Amber lane change nothing, so any count of them
// leaves the run solving; this isolates the part count for the rank.
const puzzle: PlayablePuzzle = {
  rows: ['....', 'a..A', '....', '....'],
  tray: { bridge: 4, bend: 1 },
  par: 2,
};
const spare = [put(2, 0, 'bridge'), put(2, 1, 'bridge'), put(2, 2, 'bridge'), put(2, 3, 'bridge')];

describe('judge', () => {
  it('AC-15: parts used equals the number of parts on the board', () => {
    for (const k of [0, 1, 2, 3, 4]) {
      const verdict = judge(puzzle, spare.slice(0, k));
      expect(verdict.kind).toBe('solved');
      if (verdict.kind === 'solved') expect(verdict.partsUsed).toBe(k);
    }
  });

  it('AC-15: ranks Under Par below Par, Par at Par and Solved above Par', () => {
    const rank = (k: number) => {
      const verdict = judge(puzzle, spare.slice(0, k));
      return verdict.kind === 'solved' ? verdict.rank : verdict.kind;
    };
    expect(rank(1)).toBe('under-par');
    expect(rank(2)).toBe('par');
    expect(rank(3)).toBe('solved');
    expect(rankFor(0, 1)).toBe('under-par');
    expect(rankFor(5, 5)).toBe('par');
    expect(rankFor(6, 5)).toBe('solved');
  });

  it('AC-14: returns the placement issues instead of running invalid placements', () => {
    const verdict = judge(puzzle, [put(1, 0, 'bend')]);
    expect(verdict).toEqual({ kind: 'invalid', issues: [{ index: 0, code: 'not-empty-cell' }] });
  });

  it('returns the trace for a run that does not solve', () => {
    const verdict = judge(puzzle, [put(1, 1, 'bend', 0)]); // turns the pulse away from the target
    expect(verdict.kind).toBe('unsolved');
    if (verdict.kind === 'unsolved') expect(verdict.trace.targets[0]?.lit).toBe(false);
  });
});
