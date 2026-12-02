import { checkPlacements, nextOrientation, parseBoard, PART_KINDS } from '../../shared/engine';
import type { Board, PartKind, Placement, Tray } from '../../shared/engine';

export interface Cell2 {
  row: number;
  col: number;
}

/** Every change to the board, whichever input (tap, drag or key) asked for it. */
export type BoardCommand =
  | { type: 'place'; row: number; col: number; part: PartKind }
  | { type: 'rotate'; row: number; col: number }
  | { type: 'move'; from: Cell2; to: Cell2 } // keeps part and orientation
  | { type: 'remove'; row: number; col: number }
  | { type: 'select'; part: PartKind }
  | { type: 'clear' };

export interface BoardState {
  board: Board;
  /** The tray as the puzzle hands it out; what is left is derived with `remaining`. */
  tray: Tray;
  placements: readonly Placement[];
  selected: PartKind | null;
}

/**
 * Why a command changed nothing. The board shakes for every refusal except
 * `not-rotatable`, where a Bridge or Inverter nudges instead (AC-32).
 */
export type Refusal =
  | 'none-left'
  | 'not-empty'
  | 'occupied'
  | 'no-part'
  | 'not-in-tray'
  | 'not-rotatable'
  | 'same-cell';

/** The tray's part types, in the fixed tray order. */
export function trayParts(tray: Tray): PartKind[] {
  return PART_KINDS.filter((part) => tray[part] !== undefined);
}

/** Bend when the tray has one, otherwise the first part type in the tray (AC-29). */
export function defaultSelection(tray: Tray): PartKind | null {
  const parts = trayParts(tray);
  return parts.includes('bend') ? 'bend' : (parts[0] ?? null);
}

/**
 * A fresh board for a puzzle. `placements` restores a saved board; if they do
 * not fit this puzzle (wrong tray, occupied cells) they are ignored whole.
 */
export function createBoardState(
  rows: readonly string[],
  tray: Tray,
  placements: readonly Placement[] = []
): BoardState {
  const board = parseBoard(rows);
  const fits = checkPlacements(board, tray, placements).length === 0;
  return {
    board,
    tray,
    placements: fits ? [...placements] : [],
    selected: defaultSelection(tray),
  };
}

export function remaining(state: BoardState, part: PartKind): number {
  const total = state.tray[part] ?? 0;
  const used = state.placements.filter((p) => p.part === part).length;
  return total - used;
}

export function partAt(state: BoardState, row: number, col: number): Placement | undefined {
  return state.placements.find((p) => p.row === row && p.col === col);
}

/** True for an in-bounds cell with nothing printed on it: the only cells that take a part. */
export function isEmptyCell(state: BoardState, row: number, col: number): boolean {
  return state.board.cells[row]?.[col]?.kind === 'empty';
}

/** Null when the command is legal; otherwise the reason it would change nothing. */
export function refusal(state: BoardState, command: BoardCommand): Refusal | null {
  switch (command.type) {
    case 'place': {
      if (state.tray[command.part] === undefined) return 'not-in-tray';
      if (!isEmptyCell(state, command.row, command.col)) return 'not-empty';
      if (partAt(state, command.row, command.col)) return 'occupied';
      return remaining(state, command.part) > 0 ? null : 'none-left';
    }
    case 'rotate': {
      const placed = partAt(state, command.row, command.col);
      if (!placed) return 'no-part';
      return placed.part === 'bend' || placed.part === 'splitter' ? null : 'not-rotatable';
    }
    case 'move': {
      if (!partAt(state, command.from.row, command.from.col)) return 'no-part';
      if (command.from.row === command.to.row && command.from.col === command.to.col) {
        return 'same-cell';
      }
      if (!isEmptyCell(state, command.to.row, command.to.col)) return 'not-empty';
      return partAt(state, command.to.row, command.to.col) ? 'occupied' : null;
    }
    case 'remove':
      return partAt(state, command.row, command.col) ? null : 'no-part';
    case 'select':
      return state.tray[command.part] === undefined ? 'not-in-tray' : null;
    case 'clear':
      return null;
  }
}

/**
 * The single place the board's rules live. A legal command returns a new
 * state; an illegal one returns the same object, so callers can tell a no-op
 * with `===` and ask `refusal` why.
 */
export function reduce(state: BoardState, command: BoardCommand): BoardState {
  if (refusal(state, command) !== null) return state;
  switch (command.type) {
    case 'place':
      return {
        ...state,
        placements: [
          ...state.placements,
          { row: command.row, col: command.col, part: command.part, orientation: 0 },
        ],
      };
    case 'rotate':
      return {
        ...state,
        placements: state.placements.map((p) =>
          p.row === command.row && p.col === command.col
            ? { ...p, orientation: nextOrientation(p.part, p.orientation) }
            : p
        ),
      };
    case 'move':
      return {
        ...state,
        placements: state.placements.map((p) =>
          p.row === command.from.row && p.col === command.from.col
            ? { ...p, row: command.to.row, col: command.to.col }
            : p
        ),
      };
    case 'remove':
      return {
        ...state,
        placements: state.placements.filter(
          (p) => !(p.row === command.row && p.col === command.col)
        ),
      };
    case 'select':
      return state.selected === command.part ? state : { ...state, selected: command.part };
    case 'clear':
      return state.placements.length === 0 ? state : { ...state, placements: [] };
  }
}

/** Whether a command changes the layout of parts (and so ends a run's result). */
export function editsLayout(command: BoardCommand): boolean {
  return command.type !== 'select';
}
