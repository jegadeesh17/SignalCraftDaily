import type { BoardCommand, BoardState, Cell2 } from '../board-state';
import { partAt, refusal, trayParts } from '../board-state';

/** How long a still press must last to remove a part (AC-33, AC-108). */
export const LONG_PRESS_MS = 450;

/**
 * Tap on a cell: a placed part rotates (whichever part is selected), an Empty
 * cell takes the selected part. Null when there is nothing to do.
 */
export function tapCommand(state: BoardState, row: number, col: number): BoardCommand | null {
  if (partAt(state, row, col)) return { type: 'rotate', row, col };
  if (state.selected === null) return null;
  return { type: 'place', row, col, part: state.selected };
}

/** Long press or right-click on a cell: removes the part there, if any. */
export function removeCommand(state: BoardState, row: number, col: number): BoardCommand | null {
  return partAt(state, row, col) ? { type: 'remove', row, col } : null;
}

/** What a key press asks the board screen to do. Every field is optional. */
export interface KeyEffect {
  command?: BoardCommand;
  /** Move the visible focus cell here. */
  focus?: Cell2;
  run?: boolean;
  /** Enter, change or leave keyboard move mode; `null` leaves it. */
  moving?: Cell2 | null;
}

const ARROWS: Record<string, { dr: number; dc: number }> = {
  ArrowUp: { dr: -1, dc: 0 },
  ArrowDown: { dr: 1, dc: 0 },
  ArrowLeft: { dr: 0, dc: -1 },
  ArrowRight: { dr: 0, dc: 1 },
};

/**
 * Keyboard front-end (AC-38, AC-109). Arrows move focus; Enter or Space place
 * or rotate; Delete or Backspace remove; 1 to 4 select the tray part with that
 * number; R runs; M starts moving the part under focus, Enter drops it on the
 * focused cell and Escape cancels. Returns null for keys it does not handle,
 * so the browser keeps them.
 */
export function keyEffect(
  key: string,
  state: BoardState,
  focus: Cell2,
  moving: Cell2 | null
): KeyEffect | null {
  const arrow = ARROWS[key];
  if (arrow) {
    const last = state.board.size - 1;
    return {
      focus: {
        row: Math.min(last, Math.max(0, focus.row + arrow.dr)),
        col: Math.min(last, Math.max(0, focus.col + arrow.dc)),
      },
    };
  }
  if (key === 'Enter' || key === ' ') {
    if (moving) {
      const command: BoardCommand = { type: 'move', from: moving, to: focus };
      // Illegal drops stay in move mode so the player can pick another cell.
      return refusal(state, command) === null ? { command, moving: null } : { command };
    }
    const command = tapCommand(state, focus.row, focus.col);
    return command ? { command } : {};
  }
  if (key === 'Delete' || key === 'Backspace') {
    const command = removeCommand(state, focus.row, focus.col);
    return command ? { command, moving: null } : {};
  }
  if (key === 'Escape') return moving ? { moving: null } : null;
  if (key === 'm' || key === 'M') {
    return partAt(state, focus.row, focus.col) ? { moving: focus } : {};
  }
  if (key === 'r' || key === 'R') return { run: true };
  if (/^[1-9]$/.test(key)) {
    const part = trayParts(state.tray)[Number(key) - 1];
    return part ? { command: { type: 'select', part } } : {};
  }
  return null;
}
