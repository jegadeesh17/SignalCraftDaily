import type { Placement, PlayablePuzzle } from './engine';

/**
 * The 3x3 tutorial board: one Amber emitter at the top, one Amber target on
 * the right edge, one Bend in the tray. A new Bend faces the wrong way
 * (orientation 0); two taps rotate it to orientation 2, which joins the
 * emitter to the target.
 */
export const TUTORIAL: PlayablePuzzle = {
  rows: ['.a.', '..A', '...'],
  tray: { bend: 1 },
  par: 1,
};

/** The one placement that solves the tutorial: the cell to point at, and its final orientation. */
export const TUTORIAL_SOLUTION: readonly Placement[] = [
  { row: 1, col: 1, part: 'bend', orientation: 2 },
];
