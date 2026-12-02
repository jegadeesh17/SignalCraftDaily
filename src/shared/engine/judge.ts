import { checkPlacements, parseBoard } from './board';
import { runPulses } from './run';
import type { PlayablePuzzle, Placement, Rank, Verdict } from './types';

/** AC-15: fewer parts than Par is under par, equal is par, more is solved. */
export function rankFor(partsUsed: number, par: number): Rank {
  if (partsUsed < par) return 'under-par';
  return partsUsed === par ? 'par' : 'solved';
}

/**
 * What the server calls: parse the board, check the placements, run the pulses
 * and rank the result. Throws `BoardFormatError` if the puzzle's own rows are
 * malformed.
 */
export function judge(puzzle: PlayablePuzzle, placements: readonly Placement[]): Verdict {
  const board = parseBoard(puzzle.rows);
  const issues = checkPlacements(board, puzzle.tray, placements);
  if (issues.length > 0) return { kind: 'invalid', issues };
  const trace = runPulses(board, placements);
  if (!trace.solved) return { kind: 'unsolved', trace };
  return {
    kind: 'solved',
    trace,
    partsUsed: trace.partsUsed,
    rank: rankFor(trace.partsUsed, puzzle.par),
  };
}
