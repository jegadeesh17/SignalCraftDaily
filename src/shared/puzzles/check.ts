import { dateOfPuzzle, expectedDifficulty } from '../calendar';
import {
  BoardFormatError,
  checkPlacements,
  isPartKind,
  judge,
  parseBoard,
  PART_KINDS,
  runPulses,
} from '../engine';
import type { Board, Placement, Tray } from '../engine';
import type { PuzzleProblem } from './types';

export const BOARD_SIZE = 6;

const ROW_PATTERN = /^[.#aAcC]{6}$/;
const MAX_EMITTERS = 3;
const MAX_TARGETS = 4;
const MAX_BLOCKED = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function shapeProblems(p: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (!Number.isInteger(p.number) || (p.number as number) < 1) {
    out.push('number must be an integer of at least 1');
  }
  if (p.difficulty !== 1 && p.difficulty !== 2 && p.difficulty !== 3) {
    out.push('difficulty must be 1, 2 or 3');
  }
  if (
    !Array.isArray(p.rows) ||
    p.rows.length !== BOARD_SIZE ||
    !p.rows.every((r) => typeof r === 'string' && ROW_PATTERN.test(r))
  ) {
    out.push(`rows must be ${BOARD_SIZE} strings of ${BOARD_SIZE} characters from ". # a A c C"`);
  }
  if (
    !isRecord(p.tray) ||
    !Object.entries(p.tray).every(
      ([part, count]) => isPartKind(part) && Number.isInteger(count) && (count as number) >= 0
    )
  ) {
    out.push('tray must map part names to counts of 0 or more');
  }
  if (!Number.isInteger(p.par) || (p.par as number) < 1) {
    out.push('par must be an integer of at least 1');
  }
  if (
    !Array.isArray(p.solution) ||
    !p.solution.every(
      (s) =>
        isRecord(s) &&
        Number.isInteger(s.row) &&
        Number.isInteger(s.col) &&
        Number.isInteger(s.orientation) &&
        typeof s.part === 'string'
    )
  ) {
    out.push('solution must be a list of placements');
  }
  return out;
}

function countCells(board: Board) {
  const counts = { emitters: 0, targets: 0, blocked: 0 };
  for (const line of board.cells) {
    for (const cell of line) {
      if (cell.kind === 'emitter') counts.emitters++;
      else if (cell.kind === 'target') counts.targets++;
      else if (cell.kind === 'blocked') counts.blocked++;
    }
  }
  return counts;
}

function trayTotal(tray: Tray): number {
  return PART_KINDS.reduce((sum, part) => sum + (tray[part] ?? 0), 0);
}

/**
 * The single definition of a publishable puzzle (AC-16, AC-17). Returns the
 * problems found; an empty array means the puzzle can be published. `launch` is
 * the launch date, which fixes the puzzle's date and so its expected difficulty.
 */
export function checkPuzzle(p: unknown, launch: string): PuzzleProblem[] {
  if (!isRecord(p)) return [{ code: 'shape', message: 'A puzzle must be an object' }];
  const shape = shapeProblems(p);
  if (shape.length > 0) return shape.map((message) => ({ code: 'shape', message }));

  const problems: PuzzleProblem[] = [];
  const add = (code: PuzzleProblem['code'], message: string) => problems.push({ code, message });
  const puzzle = p as unknown as {
    number: number;
    difficulty: number;
    rows: string[];
    tray: Tray;
    par: number;
    solution: Placement[];
  };

  let board: Board;
  try {
    board = parseBoard(puzzle.rows);
  } catch (error) {
    if (error instanceof BoardFormatError) return [{ code: 'rows', message: error.message }];
    throw error;
  }

  const counts = countCells(board);
  if (counts.emitters < 1 || counts.emitters > MAX_EMITTERS) {
    add('emitters', `Needs 1-${MAX_EMITTERS} emitters, has ${counts.emitters}`);
  }
  if (counts.targets < 1 || counts.targets > MAX_TARGETS) {
    add('targets', `Needs 1-${MAX_TARGETS} targets, has ${counts.targets}`);
  }
  if (counts.blocked > MAX_BLOCKED) {
    add('blocked', `Needs at most ${MAX_BLOCKED} blocked cells, has ${counts.blocked}`);
  }

  const total = trayTotal(puzzle.tray);
  if (total < puzzle.par + 1 || total > puzzle.par + 4) {
    add('tray-total', `Tray holds ${total} parts; it must hold Par + 1 to Par + 4 (${puzzle.par + 1}-${puzzle.par + 4})`);
  }
  if (puzzle.solution.length !== puzzle.par) {
    add('par', `Par is ${puzzle.par} but the solution has ${puzzle.solution.length} parts`);
  }

  const issues = checkPlacements(board, puzzle.tray, puzzle.solution);
  for (const issue of issues) {
    add('solution-invalid', `Solution placement ${issue.index}: ${issue.code}`);
  }
  if (issues.length === 0) {
    const verdict = judge(puzzle, puzzle.solution);
    if (verdict.kind !== 'solved') add('not-solved', 'The solution does not solve the puzzle');
  }

  if (runPulses(board, []).solved) {
    add('empty-board-solves', 'The empty board already solves the puzzle');
  }

  const date = dateOfPuzzle(puzzle.number, launch);
  const expected = expectedDifficulty(date);
  if (puzzle.difficulty !== expected) {
    add('difficulty', `Difficulty ${puzzle.difficulty} does not match ${date}, which should be ${expected}`);
  }
  return problems;
}
