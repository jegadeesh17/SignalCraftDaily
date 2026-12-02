import type { Cell, Heading } from '../../shared/engine';

/** The way an emitter on this edge cell fires: inward from its edge. */
function inward(size: number, row: number, col: number): Heading {
  const last = size - 1;
  if (row === 0) return 'S';
  if (row === last) return 'N';
  return col === 0 ? 'E' : 'W';
}

/**
 * Reads a puzzle's `rows` for drawing only: `.` empty, `#` blocked, `a`/`c`
 * emitters, `A`/`C` targets. The feed card uses this instead of the rules
 * engine to stay small; anything unreadable draws as an empty cell.
 */
export function parseRowsForDrawing(rows: readonly string[]): Cell[][] {
  const size = rows.length;
  return rows.map((line, row) =>
    Array.from(line, (ch, col): Cell => {
      switch (ch) {
        case '#':
          return { kind: 'blocked' };
        case 'A':
          return { kind: 'target', colour: 'amber' };
        case 'C':
          return { kind: 'target', colour: 'cyan' };
        case 'a':
          return { kind: 'emitter', colour: 'amber', fires: inward(size, row, col) };
        case 'c':
          return { kind: 'emitter', colour: 'cyan', fires: inward(size, row, col) };
        default:
          return { kind: 'empty' };
      }
    })
  );
}
