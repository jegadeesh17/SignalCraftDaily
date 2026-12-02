import { describe, expect, it } from 'vitest';
import { judge, nextOrientation, parseBoard, runPulses } from './engine';
import { TUTORIAL, TUTORIAL_SOLUTION } from './tutorial';

describe('tutorial puzzle', () => {
  it('is a 3x3 board with one emitter, one target and a tray of one Bend', () => {
    const board = parseBoard(TUTORIAL.rows);
    const kinds = board.cells.flat().map((c) => c.kind);
    expect(board.size).toBe(3);
    expect(kinds.filter((k) => k === 'emitter')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'target')).toHaveLength(1);
    expect(TUTORIAL.tray).toEqual({ bend: 1 });
  });

  it('does not solve on an empty board', () => {
    expect(runPulses(parseBoard(TUTORIAL.rows), []).solved).toBe(false);
  });

  it('solves with its one Bend at the pointed-at cell, rotated twice from the placed orientation', () => {
    const [bend] = TUTORIAL_SOLUTION;
    expect(judge(TUTORIAL, TUTORIAL_SOLUTION)).toMatchObject({ kind: 'solved', rank: 'par' });
    // A new Bend has orientation 0, which faces the wrong way; two taps reach the solution.
    const wrong = judge(TUTORIAL, [{ ...bend!, orientation: 0 }]);
    expect(wrong.kind).toBe('unsolved');
    const afterOneTap = nextOrientation('bend', 0);
    expect(judge(TUTORIAL, [{ ...bend!, orientation: afterOneTap }]).kind).toBe('unsolved');
    expect(nextOrientation('bend', afterOneTap)).toBe(bend!.orientation);
  });
});
