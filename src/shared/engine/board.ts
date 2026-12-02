import { isPartKind, orientationCount } from './parts';
import type {
  Board,
  Cell,
  Heading,
  PlacementIssue,
  Placement,
  Tray,
} from './types';

export class BoardFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BoardFormatError';
  }
}

const MIN_SIZE = 3;

/** Heading an emitter on this edge cell fires, or null for corners and interior cells. */
function inwardHeading(size: number, row: number, col: number): Heading | null {
  const last = size - 1;
  const onRowEdge = row === 0 || row === last;
  const onColEdge = col === 0 || col === last;
  if (onRowEdge === onColEdge) return null; // corner (both) or interior (neither)
  if (row === 0) return 'S';
  if (row === last) return 'N';
  return col === 0 ? 'E' : 'W';
}

/**
 * Parses `rows` into a board: `.` empty, `#` blocked, `a`/`c` Amber/Cyan
 * emitter, `A`/`C` Amber/Cyan target. An emitter sits on a non-corner edge cell
 * and fires inward from that edge.
 */
export function parseBoard(rows: readonly string[]): Board {
  const size = rows.length;
  if (size < MIN_SIZE) {
    throw new BoardFormatError(`Board needs at least ${MIN_SIZE} rows, got ${size}`);
  }
  const cells: Cell[][] = rows.map((line, row) => {
    if (typeof line !== 'string' || line.length !== size) {
      throw new BoardFormatError(`Row ${row} must be a string of ${size} characters`);
    }
    return Array.from(line, (ch, col): Cell => {
      switch (ch) {
        case '.':
          return { kind: 'empty' };
        case '#':
          return { kind: 'blocked' };
        case 'A':
          return { kind: 'target', colour: 'amber' };
        case 'C':
          return { kind: 'target', colour: 'cyan' };
        case 'a':
        case 'c': {
          const fires = inwardHeading(size, row, col);
          if (!fires) {
            throw new BoardFormatError(
              `Emitter at row ${row}, column ${col} must sit on a non-corner edge cell`
            );
          }
          return { kind: 'emitter', colour: ch === 'a' ? 'amber' : 'cyan', fires };
        }
        default:
          throw new BoardFormatError(
            `Unknown cell '${ch}' at row ${row}, column ${col}`
          );
      }
    });
  });
  return { size, cells };
}

/**
 * Validates placements against the board and tray (AC-14). Returns one issue per
 * offending placement and code; an empty array means the placements are valid.
 * Where several placements claim one cell or exceed the tray, the earlier ones
 * count and the later ones are reported.
 */
export function checkPlacements(
  board: Board,
  tray: Tray,
  placements: readonly Placement[]
): PlacementIssue[] {
  const issues: PlacementIssue[] = [];
  const taken = new Set<number>();
  const used = new Map<string, number>();
  placements.forEach((p, index) => {
    if (!isPartKind(p.part)) {
      issues.push({ index, code: 'unknown-part' });
      return;
    }
    if (
      !Number.isInteger(p.orientation) ||
      p.orientation < 0 ||
      p.orientation >= orientationCount(p.part)
    ) {
      issues.push({ index, code: 'bad-orientation' });
    }
    const inside =
      Number.isInteger(p.row) &&
      Number.isInteger(p.col) &&
      p.row >= 0 &&
      p.col >= 0 &&
      p.row < board.size &&
      p.col < board.size;
    if (!inside) {
      issues.push({ index, code: 'out-of-bounds' });
    } else {
      const cell = board.cells[p.row]?.[p.col];
      if (cell?.kind !== 'empty') {
        issues.push({ index, code: 'not-empty-cell' });
      } else {
        const key = p.row * board.size + p.col;
        if (taken.has(key)) issues.push({ index, code: 'duplicate-cell' });
        taken.add(key);
      }
    }
    const count = (used.get(p.part) ?? 0) + 1;
    used.set(p.part, count);
    if (count > (tray[p.part] ?? 0)) issues.push({ index, code: 'over-tray' });
  });
  return issues;
}

/**
 * The placements that can take effect: a known part with a valid orientation on
 * an Empty cell, the first on each cell. Tray counts are not checked here.
 */
export function applicablePlacements(
  board: Board,
  placements: readonly Placement[]
): Placement[] {
  const taken = new Set<number>();
  return placements.filter((p) => {
    if (!isPartKind(p.part)) return false;
    if (
      !Number.isInteger(p.orientation) ||
      p.orientation < 0 ||
      p.orientation >= orientationCount(p.part)
    ) {
      return false;
    }
    if (!Number.isInteger(p.row) || !Number.isInteger(p.col)) return false;
    if (board.cells[p.row]?.[p.col]?.kind !== 'empty') return false;
    const key = p.row * board.size + p.col;
    if (taken.has(key)) return false;
    taken.add(key);
    return true;
  });
}
