import { describe, expect, it } from 'vitest';
import { parseBoard, runPulses } from '../../shared/engine';
import { TUTORIAL, TUTORIAL_SOLUTION } from '../../shared/tutorial';
import { leakMarks, overlayAt } from './trail';

const solved = () => runPulses(parseBoard(TUTORIAL.rows), TUTORIAL_SOLUTION);

describe('trail overlay', () => {
  it('draws only the emitter stub at step 0', () => {
    const overlay = overlayAt(solved(), 0);
    expect(overlay.segments).toEqual([{ row: 0, col: 1, side: 'S', colour: 'amber' }]);
    expect(overlay.heads).toHaveLength(1);
  });

  it('draws both halves of a Bend once the pulse has turned, and keeps the earlier track', () => {
    const trace = solved();
    const overlay = overlayAt(trace, 1);
    const sides = overlay.segments.filter((s) => s.row === 1 && s.col === 1).map((s) => s.side);
    expect(sides.sort()).toEqual(['E', 'N']); // arrives from the north, leaves east
    expect(overlay.segments.some((s) => s.row === 0 && s.col === 1)).toBe(true);
  });

  it('clamps a frame past the end to the final frame', () => {
    const trace = solved();
    expect(overlayAt(trace, 99).segments).toEqual(overlayAt(trace, trace.frames.length - 1).segments);
  });

  it('draws the arrival half where a pulse hit the back of a part, and marks the leak', () => {
    // A Bend facing away from the emitter: the pulse enters through a side it does not join.
    const trace = runPulses(parseBoard(TUTORIAL.rows), [
      { row: 1, col: 1, part: 'bend', orientation: 3 },
    ]);
    expect(trace.ends.some((e) => e.reason === 'leak-part')).toBe(true);
    const overlay = overlayAt(trace, trace.frames.length);
    expect(overlay.segments.some((s) => s.row === 1 && s.col === 1 && s.side === 'N')).toBe(true);
    expect(leakMarks(trace)).toContainEqual({ row: 1, col: 1, side: 'N', colour: 'amber' });
  });

  it('marks an edge leak on the last cell, at the side it left through', () => {
    const trace = runPulses(parseBoard(TUTORIAL.rows), []);
    expect(leakMarks(trace)).toContainEqual({ row: 2, col: 1, side: 'S', colour: 'amber' });
  });

  it('marks a pulse that ran into a blocked cell on the cell before it', () => {
    const trace = runPulses(parseBoard(['.a.', '.#A', '...']), []);
    expect(leakMarks(trace)).toContainEqual({ row: 0, col: 1, side: 'S', colour: 'amber' });
  });
});
