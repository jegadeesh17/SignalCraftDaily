import type { Placement, Tray } from '../engine';

/** A puzzle as stored in `data/NNN.json`: the public fields plus our own solution. */
export interface LibraryPuzzle {
  number: number;
  difficulty: 1 | 2 | 3;
  rows: readonly string[];
  tray: Tray;
  par: number;
  solution: readonly Placement[];
}

export type PuzzleProblemCode =
  | 'shape'
  | 'rows'
  | 'emitters'
  | 'targets'
  | 'blocked'
  | 'tray-total'
  | 'par'
  | 'solution-invalid'
  | 'not-solved'
  | 'empty-board-solves'
  | 'difficulty';

export interface PuzzleProblem {
  code: PuzzleProblemCode;
  message: string;
}
