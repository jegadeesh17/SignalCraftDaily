// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LAUNCH_DATE } from '../../shared/calendar';
import { checkPuzzle, getPuzzle } from '../../shared/puzzles/library';
import type { LibraryPuzzle } from '../../shared/puzzles/library';
import {
  AUTHOR_SENTINEL,
  computePar,
  cycleCell,
  problems,
  savePuzzle,
  serializePuzzle,
  toPuzzleJson,
} from './model';
import type { PuzzleDraft, PuzzleStore } from './model';

const DATA_DIR = path.resolve(import.meta.dirname, '../../shared/puzzles/data');

function draftOf(n: number): PuzzleDraft {
  const p = getPuzzle(n) as LibraryPuzzle;
  return { number: p.number, difficulty: p.difficulty, rows: p.rows, tray: p.tray, solution: p.solution };
}

/** Puzzle 1's board and solution filed as #6, a Sunday, so difficulty 3. */
function newPuzzle(): LibraryPuzzle {
  return { ...(getPuzzle(1) as LibraryPuzzle), number: 6, difficulty: 3 };
}

function fakeStore(existing: string[] = []) {
  const written = new Map<string, string>();
  const store: PuzzleStore = {
    exists: (file) => existing.includes(file) || written.has(file),
    write: (file, text) => void written.set(file, text),
  };
  return { store, written };
}

describe('authoring model', () => {
  it('exports the authoring sentinel', () => {
    expect(AUTHOR_SENTINEL).toBe('sc-puzzle-author');
  });

  it('cycleCell steps through . # a c A C and wraps', () => {
    const seen: string[] = [];
    let c = '.';
    for (let i = 0; i < 6; i++) {
      c = cycleCell(c);
      seen.push(c);
    }
    expect(seen).toEqual(['#', 'a', 'c', 'A', 'C', '.']);
  });

  it('cycleCell resets an unknown character to empty', () => {
    expect(cycleCell('x')).toBe('.');
    expect(cycleCell('')).toBe('.');
  });

  it('AC-110: computePar is the part count of a solving placement', () => {
    const draft = draftOf(1);
    expect(computePar(draft, draft.solution)).toBe(3);
    expect(computePar(draftOf(2), draftOf(2).solution)).toBe(4);
  });

  it('AC-110: computePar is null for a placement that does not solve', () => {
    const draft = draftOf(1);
    expect(computePar(draft, [])).toBeNull();
    expect(computePar(draft, draft.solution.slice(0, 2))).toBeNull();
  });

  it('AC-110: computePar is null for invalid placements and for a malformed board', () => {
    const draft = draftOf(1);
    const outside = [{ row: 9, col: 9, part: 'bend', orientation: 0 }] as const;
    expect(computePar(draft, outside)).toBeNull();
    expect(computePar({ ...draft, rows: ['..', '..'] }, draft.solution)).toBeNull();
  });

  it.each([1, 2, 3, 4, 5])('AC-16: puzzle %i round-trips through toPuzzleJson unchanged', (n) => {
    const json = toPuzzleJson(draftOf(n));
    expect(json).toEqual(getPuzzle(n));
    expect(serializePuzzle(json)).toBe(readFileSync(path.join(DATA_DIR, `${String(n).padStart(3, '0')}.json`), 'utf8'));
  });

  it('toPuzzleJson sets par to the solution length and drops empty tray entries', () => {
    const draft = { ...draftOf(1), tray: { bend: 3, splitter: 1, bridge: 0 } };
    const json = toPuzzleJson({ ...draft, solution: draft.solution.slice(0, 2) });
    expect(json.par).toBe(2);
    expect(json.tray).toEqual({ bend: 3, splitter: 1 });
    expect(Object.keys(json)).toEqual(['number', 'difficulty', 'rows', 'tray', 'par', 'solution']);
  });

  it('problems is empty for a publishable draft and reports its date and weekday difficulty', () => {
    expect(problems(draftOf(1))).toEqual({ problems: [], date: LAUNCH_DATE, expectedDifficulty: 1 });
    expect(problems(draftOf(5)).date).toBe('2026-12-12');
    expect(problems(draftOf(5)).expectedDifficulty).toBe(3);
  });

  it('problems lists checkPuzzle findings, such as a difficulty off the weekday rule', () => {
    const report = problems({ ...draftOf(1), difficulty: 3 });
    expect(report.problems.map((p) => p.code)).toEqual(['difficulty']);
    expect(report.expectedDifficulty).toBe(1);
  });

  it('problems does not throw for a number that is not a puzzle number', () => {
    for (const number of [Number.NaN, 0, 1.5, 1_000_000_000_000_000]) {
      const report = problems({ ...draftOf(1), number });
      expect(report.problems.length, String(number)).toBeGreaterThan(0);
      expect(report.date).toBeNull();
    }
  });
});

describe('save handler', () => {
  it('AC-110: writes a valid puzzle as the zero-padded file with 2-space JSON and a trailing newline', () => {
    const { store, written } = fakeStore();
    const puzzle = newPuzzle();
    expect(checkPuzzle(puzzle, LAUNCH_DATE)).toEqual([]);
    expect(savePuzzle(puzzle, store)).toEqual({ status: 200, file: '006.json' });
    const text = written.get('006.json') as string;
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text)).toEqual(puzzle);
    expect(text).toBe(serializePuzzle(puzzle));
    expect(text).toContain('\n  "number": 6,');
  });

  it('AC-110: refuses a puzzle with checkPuzzle problems with 422 and the problems, and writes nothing', () => {
    const { store, written } = fakeStore();
    const result = savePuzzle({ ...newPuzzle(), par: 9 }, store);
    expect(result.status).toBe(422);
    if (result.status !== 422) throw new Error('expected a 422');
    expect(result.problems.map((p) => p.code)).toContain('par');
    expect(written.size).toBe(0);

    const wrongDay = savePuzzle({ ...newPuzzle(), difficulty: 1 }, store);
    expect(wrongDay.status).toBe(422);
    expect(written.size).toBe(0);
  });

  it('refuses ids that are not whole numbers in range, so no caller text reaches a path', () => {
    const { store, written } = fakeStore();
    for (const number of ['../../evil', '7', '', 0, -1, 1.5, null, 1000, 1e21, Infinity]) {
      const result = savePuzzle({ ...newPuzzle(), number }, store);
      expect(result.status, String(number)).toBe(422);
    }
    expect(written.size).toBe(0);
  });

  it('refuses a body that is not a puzzle object with 400', () => {
    const { store, written } = fakeStore();
    for (const body of [null, undefined, 'text', 42, [], [newPuzzle()]]) {
      expect(savePuzzle(body, store).status).toBe(400);
    }
    expect(written.size).toBe(0);
  });

  it('never overwrites an existing file unless asked to', () => {
    const { store, written } = fakeStore(['006.json']);
    expect(savePuzzle(newPuzzle(), store).status).toBe(409);
    expect(written.size).toBe(0);
    expect(savePuzzle(newPuzzle(), store, { overwrite: true })).toEqual({ status: 200, file: '006.json' });
    expect(written.has('006.json')).toBe(true);
  });

  it('writes only the schema fields, dropping anything else in the body', () => {
    const { store, written } = fakeStore();
    savePuzzle({ ...newPuzzle(), path: '../x', note: 'hi' }, store);
    expect(Object.keys(JSON.parse(written.get('006.json') as string))).toEqual([
      'number',
      'difficulty',
      'rows',
      'tray',
      'par',
      'solution',
    ]);
  });
});
