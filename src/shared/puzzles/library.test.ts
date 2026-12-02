import { describe, expect, it } from 'vitest';
import { LAUNCH_DATE } from '../calendar';
import { judge, parseBoard, runPulses } from '../engine';
import { checkPuzzle, getPuzzle, LIBRARY_SENTINEL, puzzleCount, toPublic } from './library';
import type { LibraryPuzzle } from './library';

const files = import.meta.glob<unknown>('./data/*.json', { eager: true, import: 'default' });
const fileNames = Object.keys(files).sort();
const numbers = Array.from({ length: puzzleCount() }, (_, i) => i + 1);
const puzzles = numbers.map((n) => getPuzzle(n) as LibraryPuzzle);

describe('puzzle library content', () => {
  it('AC-16: holds at least 5 puzzles', () => {
    expect(puzzleCount()).toBeGreaterThanOrEqual(5);
  });

  it('AC-16: numbers puzzles 1..N with no gaps, one file each, every file registered', () => {
    expect(fileNames).toEqual(numbers.map((n) => `./data/${String(n).padStart(3, '0')}.json`));
    for (const n of numbers) {
      expect(getPuzzle(n)?.number, `puzzle ${n}`).toBe(n);
      expect(getPuzzle(n), `file ${n}`).toEqual(files[`./data/${String(n).padStart(3, '0')}.json`]);
    }
    expect(getPuzzle(0)).toBeUndefined();
    expect(getPuzzle(puzzleCount() + 1)).toBeUndefined();
    expect(getPuzzle(1.5)).toBeUndefined();
  });

  it.each(numbers)('AC-16: puzzle %i passes checkPuzzle', (n) => {
    expect(checkPuzzle(getPuzzle(n), LAUNCH_DATE)).toEqual([]);
  });

  it.each(numbers)('AC-16: puzzle %i has a solution that solves in exactly Par parts, and an empty board that does not', (n) => {
    const p = getPuzzle(n) as LibraryPuzzle;
    const verdict = judge(p, p.solution);
    expect(verdict.kind).toBe('solved');
    if (verdict.kind === 'solved') {
      expect(verdict.partsUsed).toBe(p.par);
      expect(verdict.rank).toBe('par');
    }
    expect(runPulses(parseBoard(p.rows), []).solved).toBe(false);
  });

  it('AC-17: no two puzzles share a layout', () => {
    const layouts = new Set(puzzles.map((p) => p.rows.join('/')));
    expect(layouts.size).toBe(puzzles.length);
  });

  it.each(numbers)('AC-13: golden trace of the solution to puzzle %i', (n) => {
    const p = getPuzzle(n) as LibraryPuzzle;
    expect(runPulses(parseBoard(p.rows), p.solution)).toMatchSnapshot();
  });
});

// The 21-puzzle launch library (#1 to #21, 2026-12-08 to 2026-12-28). It runs
// once puzzle #21 exists; until then the content checks above cover what is there.
describe.skipIf(puzzleCount() < 21)('AC-17: the 21-puzzle launch library', () => {
  it('has #1 to #21 present, valid and distinct', () => {
    for (let n = 1; n <= 21; n++) {
      expect(getPuzzle(n), `puzzle ${n}`).toBeDefined();
      expect(checkPuzzle(getPuzzle(n), LAUNCH_DATE), `puzzle ${n}`).toEqual([]);
    }
    expect(new Set(puzzles.slice(0, 21).map((p) => p.rows.join('/'))).size).toBe(21);
  });
});

describe('checkPuzzle rejects what it should', () => {
  const valid = getPuzzle(1) as LibraryPuzzle;
  const codes = (p: unknown) => checkPuzzle(p, LAUNCH_DATE).map((problem) => problem.code);
  const with_ = (change: Record<string, unknown>) => ({ ...valid, ...change });

  it('passes the real puzzle and rejects non-objects and missing fields', () => {
    expect(codes(valid)).toEqual([]);
    expect(codes(null)).toEqual(['shape']);
    expect(codes('puzzle')).toEqual(['shape']);
    expect(codes({ number: 1 })).toContain('shape');
  });

  it('rejects a wrong-size board, unknown characters and misplaced emitters', () => {
    expect(codes(with_({ rows: valid.rows.slice(0, 5) }))).toContain('shape');
    expect(codes(with_({ rows: valid.rows.map((r) => r.replace('A', 'x')) }))).toContain('shape');
    expect(codes(with_({ rows: ['a.....', ...valid.rows.slice(1)] }))).toEqual(['rows']);
  });

  it('rejects too many or too few emitters, targets and blocked cells', () => {
    const empty = ['......', '......', '......', '......', '......', '......'];
    expect(codes(with_({ rows: empty }))).toEqual(expect.arrayContaining(['emitters', 'targets']));
    expect(codes(with_({ rows: ['.aaa..', '.....A', '......', '......', '......', '......'] }))).not.toContain('emitters');
    expect(codes(with_({ rows: ['.aaaa.', '.....A', '......', '......', '......', '......'] }))).toContain('emitters');
    expect(codes(with_({ rows: ['.a....', 'AAAAA.', 'A.....', '......', '......', '......'] }))).toContain('targets');
    expect(codes(with_({ rows: ['.a####', '.A####', '#.....', '......', '......', '......'] }))).toContain('blocked');
  });

  it('AC-16: rejects a tray outside Par + 1 to Par + 4, and a Par that is not the solution length', () => {
    expect(codes(with_({ tray: { bend: 2, splitter: 1 } }))).toContain('tray-total');
    expect(codes(with_({ tray: { bend: 5, splitter: 3 } }))).toContain('tray-total');
    expect(codes(with_({ par: 2 }))).toEqual(expect.arrayContaining(['par']));
  });

  it('AC-16: rejects a solution that is invalid or does not solve', () => {
    const wrongTurn = [{ ...valid.solution[1], orientation: 0 }, valid.solution[0], valid.solution[2]];
    expect(codes(with_({ solution: wrongTurn }))).toEqual(['not-solved']);
    expect(codes(with_({ solution: [{ row: 0, col: 3, part: 'bend', orientation: 0 }, ...valid.solution.slice(1)] }))).toContain('solution-invalid');
    expect(codes(with_({ solution: [valid.solution[0], valid.solution[1], valid.solution[1]] }))).toContain('solution-invalid');
  });

  it('AC-16: rejects a puzzle the empty board already solves', () => {
    const trivial = with_({ rows: ['......', 'a....A', '......', '......', '......', '......'], par: 3 });
    expect(codes(trivial)).toContain('empty-board-solves');
  });

  it('AC-17: rejects a difficulty that does not match the puzzle date', () => {
    expect(codes(with_({ difficulty: 2 }))).toEqual(['difficulty']);
    expect(codes(with_({ number: 2 }))).toEqual(['difficulty']);
  });
});

describe('toPublic', () => {
  it('AC-18: copies only the public fields and adds the date, never the solution', () => {
    const p = getPuzzle(1) as LibraryPuzzle;
    const pub = toPublic(p, LAUNCH_DATE);
    expect(Object.keys(pub).sort()).toEqual(['dateUtc', 'difficulty', 'number', 'par', 'rows', 'tray']);
    expect(pub).toEqual({
      number: 1,
      dateUtc: '2026-12-08',
      difficulty: 1,
      par: p.par,
      rows: [...p.rows],
      tray: p.tray,
    });
    expect(JSON.stringify(pub)).not.toContain('solution');
  });

  it('AC-18: a field added to a library puzzle does not leak', () => {
    const extra = { ...(getPuzzle(1) as LibraryPuzzle), secret: 'hidden', hint: [1, 2] };
    expect(Object.keys(toPublic(extra, LAUNCH_DATE))).not.toEqual(expect.arrayContaining(['secret']));
    expect(JSON.stringify(toPublic(extra, LAUNCH_DATE))).not.toContain('hidden');
  });

  it('returns copies, so changing the result leaves the library intact', () => {
    const pub = toPublic(getPuzzle(1) as LibraryPuzzle, LAUNCH_DATE);
    pub.rows[0] = 'xxxxxx';
    pub.tray.bend = 99;
    expect(getPuzzle(1)?.rows[0]).not.toBe('xxxxxx');
    expect(getPuzzle(1)?.tray.bend).not.toBe(99);
  });

  it('exposes the library sentinel the build test searches for', () => {
    expect(LIBRARY_SENTINEL).toBe('sc-puzzle-library');
  });
});
