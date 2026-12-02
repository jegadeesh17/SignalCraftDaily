import { dateOfPuzzle, expectedDifficulty, LAUNCH_DATE } from '../../shared/calendar';
import { isPartKind, judge } from '../../shared/engine';
import type { Placement, Tray } from '../../shared/engine';
import { checkPuzzle } from '../../shared/puzzles/check';
import type { LibraryPuzzle, PuzzleProblem } from '../../shared/puzzles/types';

/**
 * Marker string that must never appear in the production client bundle: the
 * authoring page is dev only. The build test searches for it.
 */
export const AUTHOR_SENTINEL = 'sc-puzzle-author';

/** The order a tapped cell cycles through. */
const CELL_CYCLE = ['.', '#', 'a', 'c', 'A', 'C'] as const;
export type CellChar = (typeof CELL_CYCLE)[number];

/** The highest puzzle number a three-digit file name can hold. */
const MAX_FILE_NUMBER = 999;

/** True for a number that is too large to name a file (and to compute a date for safely). */
function isOutOfRange(n: unknown): boolean {
  return typeof n === 'number' && n > MAX_FILE_NUMBER;
}

function rangeProblem(): PuzzleProblem {
  return { code: 'shape', message: `number must be at most ${MAX_FILE_NUMBER}` };
}

/** A puzzle being edited. Par is not part of it: it is always the solution's part count. */
export interface PuzzleDraft {
  number: number;
  difficulty: 1 | 2 | 3;
  rows: readonly string[];
  tray: Tray;
  solution: readonly Placement[];
}

/** What the authoring panel shows next to a draft. */
export interface DraftReport {
  /** `checkPuzzle` problems; empty means the draft can be saved. */
  problems: PuzzleProblem[];
  /** The UTC date the puzzle number belongs to, or null when the number is not a valid puzzle number. */
  date: string | null;
  /** The difficulty the weekday rule expects on that date, or null when there is no date. */
  expectedDifficulty: 1 | 2 | 3 | null;
}

/** The next cell character after `char` in `. # a c A C`; anything unknown becomes `.`. */
export function cycleCell(char: string): CellChar {
  const at = CELL_CYCLE.indexOf(char as CellChar);
  return CELL_CYCLE[(at + 1) % CELL_CYCLE.length] as CellChar;
}

/**
 * The Par a placement earns: its part count when it solves the draft's board,
 * otherwise null (unsolved, invalid placements or a malformed board).
 */
export function computePar(draft: PuzzleDraft, placements: readonly Placement[]): number | null {
  try {
    const verdict = judge({ rows: draft.rows, tray: draft.tray, par: placements.length }, placements);
    return verdict.kind === 'solved' ? placements.length : null;
  } catch {
    // parseBoard throws on a board that is not yet well formed; there is no Par to show.
    return null;
  }
}

/** The draft in the exact library schema, with Par set to the solution's length. */
export function toPuzzleJson(draft: PuzzleDraft): LibraryPuzzle {
  const tray: Tray = {};
  for (const [part, count] of Object.entries(draft.tray)) {
    if (isPartKind(part) && count !== undefined && count > 0) tray[part] = count;
  }
  return {
    number: draft.number,
    difficulty: draft.difficulty,
    rows: [...draft.rows],
    tray,
    par: draft.solution.length,
    solution: draft.solution.map((s) => ({
      row: s.row,
      col: s.col,
      part: s.part,
      orientation: s.orientation,
    })),
  };
}

/** Everything the authoring panel lists: the `checkPuzzle` problems, the puzzle's date and the weekday difficulty. */
export function problems(draft: PuzzleDraft): DraftReport {
  if (isOutOfRange(draft.number)) {
    return { problems: [rangeProblem()], date: null, expectedDifficulty: null };
  }
  const list = checkPuzzle(toPuzzleJson(draft), LAUNCH_DATE);
  if (!Number.isInteger(draft.number) || draft.number < 1) {
    return { problems: list, date: null, expectedDifficulty: null };
  }
  const date = dateOfPuzzle(draft.number, LAUNCH_DATE);
  return { problems: list, date, expectedDifficulty: expectedDifficulty(date) };
}

/**
 * The text of a data file: 2-space JSON with a trailing newline, with `rows`,
 * `tray` and each placement on one line, as the files in `data/` are written.
 */
export function serializePuzzle(puzzle: LibraryPuzzle): string {
  const rows = `[${puzzle.rows.map((r) => JSON.stringify(r)).join(', ')}]`;
  const tray = Object.entries(puzzle.tray).map(([part, count]) => `${JSON.stringify(part)}: ${count}`);
  const trayText = tray.length === 0 ? '{}' : `{ ${tray.join(', ')} }`;
  const placements = puzzle.solution.map(
    (s) =>
      `    { "row": ${s.row}, "col": ${s.col}, "part": ${JSON.stringify(s.part)}, "orientation": ${s.orientation} }`
  );
  const solution = placements.length === 0 ? '[]' : `[\n${placements.join(',\n')}\n  ]`;
  return [
    '{',
    `  "number": ${puzzle.number},`,
    `  "difficulty": ${puzzle.difficulty},`,
    `  "rows": ${rows},`,
    `  "tray": ${trayText},`,
    `  "par": ${puzzle.par},`,
    `  "solution": ${solution}`,
    '}',
    '',
  ].join('\n');
}


/** Where saved puzzles go. `file` is always a bare `NNN.json` name built here, never caller input. */
export interface PuzzleStore {
  exists(file: string): boolean;
  write(file: string, text: string): void;
}

export type SaveResult =
  | { status: 200; file: string }
  | { status: 400; error: string }
  | { status: 409; error: string }
  | { status: 422; problems: PuzzleProblem[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The save endpoint's logic. The body must pass `checkPuzzle` (the same check
 * the content test uses) before anything is written. The file name comes from
 * the validated integer puzzle number, so no caller text reaches the path. An
 * existing file is left alone unless `overwrite` is set.
 */
export function savePuzzle(
  body: unknown,
  store: PuzzleStore,
  options: { overwrite?: boolean } = {}
): SaveResult {
  if (!isRecord(body)) return { status: 400, error: 'The request body must be a puzzle object' };

  if (isOutOfRange(body.number)) return { status: 422, problems: [rangeProblem()] };
  const found = checkPuzzle(body, LAUNCH_DATE);
  if (found.length > 0) return { status: 422, problems: found };

  const puzzle = body as unknown as LibraryPuzzle;
  const file = `${String(puzzle.number).padStart(3, '0')}.json`;
  if (store.exists(file) && options.overwrite !== true) {
    return { status: 409, error: `${file} already exists; save with overwrite to replace it` };
  }
  store.write(file, serializePuzzle(toPuzzleJson({ ...puzzle })));
  return { status: 200, file };
}
