import type { PublicPuzzle } from '../api';
import { dateOfPuzzle } from '../calendar';
import { PART_KINDS } from '../engine';
import type { Tray } from '../engine';
import type { LibraryPuzzle } from './types';
import p001 from './data/001.json';
import p002 from './data/002.json';
import p003 from './data/003.json';
import p004 from './data/004.json';
import p005 from './data/005.json';
import p006 from './data/006.json';
import p007 from './data/007.json';
import p008 from './data/008.json';
import p009 from './data/009.json';
import p010 from './data/010.json';
import p011 from './data/011.json';
import p012 from './data/012.json';
import p013 from './data/013.json';
import p014 from './data/014.json';
import p015 from './data/015.json';
import p016 from './data/016.json';
import p017 from './data/017.json';
import p018 from './data/018.json';
import p019 from './data/019.json';
import p020 from './data/020.json';
import p021 from './data/021.json';

export { checkPuzzle } from './check';
export type { LibraryPuzzle, PuzzleProblem, PuzzleProblemCode } from './types';

/**
 * Marker string that must never appear in the production client bundle: the
 * library holds our solutions. The build test searches for it.
 */
export const LIBRARY_SENTINEL = 'sc-puzzle-library';

// Add each new data file here. The content test checks every file in `data/`
// is listed, that each passes `checkPuzzle` and that numbering has no gaps, so
// the cast below is safe for anything that reaches a release.
const FILES: readonly unknown[] = [
  p001,
  p002,
  p003,
  p004,
  p005,
  p006,
  p007,
  p008,
  p009,
  p010,
  p011,
  p012,
  p013,
  p014,
  p015,
  p016,
  p017,
  p018,
  p019,
  p020,
  p021,
];

const PUZZLES = FILES as readonly LibraryPuzzle[];
const BY_NUMBER = new Map(PUZZLES.map((p) => [p.number, p]));

export function getPuzzle(n: number): LibraryPuzzle | undefined {
  return BY_NUMBER.get(n);
}

export function puzzleCount(): number {
  return PUZZLES.length;
}

/** The client-safe view of a puzzle. Each field is named, so a new field never leaks by default (AC-18). */
export function toPublic(p: LibraryPuzzle, launch: string): PublicPuzzle {
  const tray: Tray = {};
  for (const part of PART_KINDS) {
    const count = p.tray[part];
    if (count !== undefined) tray[part] = count;
  }
  return {
    number: p.number,
    dateUtc: dateOfPuzzle(p.number, launch),
    difficulty: p.difficulty,
    par: p.par,
    rows: [...p.rows],
    tray,
  };
}
