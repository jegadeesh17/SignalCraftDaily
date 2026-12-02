import { parseBoard } from './board';
import { runPulses } from './run';
import type { Orientation, PartKind, Placement, RunTrace } from './types';

/** Shorthand for a placement in tests. */
export function put(
  row: number,
  col: number,
  part: PartKind,
  orientation: Orientation = 0
): Placement {
  return { row, col, part, orientation };
}

/** Parses `rows` and runs the pulses with `placements`. */
export function run(rows: string[], placements: Placement[] = []): RunTrace {
  return runPulses(parseBoard(rows), placements);
}
