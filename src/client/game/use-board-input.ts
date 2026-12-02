import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import type { PartKind } from '../../shared/engine';
import { partAt, refusal } from './board-state';
import type { BoardCommand, BoardState, Cell2, Refusal } from './board-state';
import { startGesture } from './input/drag';
import type { DragOrigin, DragView, DropTarget, Gesture, Point } from './input/drag';
import { keyEffect, removeCommand, tapCommand } from './input/tap';

/** A one-shot bit of feedback on a cell or tray slot: a shake for a refusal, a nudge for a part that does not turn. */
export interface Feedback {
  n: number;
  kind: 'shake' | 'nudge';
  cell?: Cell2;
  part?: PartKind;
}

export interface BoardInputOptions {
  state: BoardState;
  /** The board is read-only (an end card, a revealed solution). */
  readOnly: boolean;
  /** A run is animating: any input skips to its end and changes nothing (AC-40). */
  running: boolean;
  apply: (command: BoardCommand) => void;
  skipRun: () => void;
  run: () => void;
}

const OFF_BOARD: DropTarget = { kind: 'off-board' };
const cellKey = (row: number, col: number) => `${row}:${col}`;

/**
 * Wires the tap, drag and keyboard front-ends to the board screen. Every
 * front-end ends in a `BoardCommand`; legality lives in `reduce`, so this hook
 * only decides which command a gesture means and what feedback a refusal gets.
 */
export function useBoardInput(options: BoardInputOptions) {
  const { state, readOnly, running } = options;
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const gridRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const gesture = useRef<{ g: Gesture; stop: () => void } | null>(null);
  const [drag, setDrag] = useState<DragView | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [focus, setFocus] = useState<Cell2>({ row: 0, col: 0 });
  const [moving, setMoving] = useState<Cell2 | null>(null);

  const fx = useCallback((next: Omit<Feedback, 'n'>) => {
    setFeedback((previous) => ({ ...next, n: (previous?.n ?? 0) + 1 }));
  }, []);

  /** Shakes the cell or tray slot a refused command came from. */
  const refuse = useCallback(
    (reason: Refusal, origin?: DragOrigin) => {
      const current = latest.current.state;
      if (reason === 'not-rotatable' && origin?.kind === 'cell') {
        fx({ kind: 'nudge', cell: { row: origin.row, col: origin.col } });
      } else if (reason === 'none-left') {
        const part = origin?.kind === 'tray' ? origin.part : current.selected;
        if (part) fx({ kind: 'shake', part });
      } else if (reason === 'not-empty' || reason === 'occupied' || reason === 'same-cell') {
        if (origin?.kind === 'cell') fx({ kind: 'shake', cell: { row: origin.row, col: origin.col } });
        else if (origin?.kind === 'tray') fx({ kind: 'shake', part: origin.part });
      }
    },
    [fx]
  );

  const act = useCallback(
    (command: BoardCommand, origin?: DragOrigin) => {
      const reason = refusal(latest.current.state, command);
      if (reason) refuse(reason, origin);
      else latest.current.apply(command);
    },
    [refuse]
  );

  const locate = useCallback((point: Point): DropTarget => {
    const grid = gridRef.current;
    if (!grid) return OFF_BOARD;
    const rect = grid.getBoundingClientRect();
    if (point.x < rect.left || point.x >= rect.right || point.y < rect.top || point.y >= rect.bottom) {
      return OFF_BOARD;
    }
    const size = latest.current.state.board.size;
    return {
      kind: 'cell',
      row: Math.min(size - 1, Math.floor(((point.y - rect.top) / rect.height) * size)),
      col: Math.min(size - 1, Math.floor(((point.x - rect.left) / rect.width) * size)),
    };
  }, []);

  const begin = useCallback(
    (origin: DragOrigin, event: PointerEvent) => {
      gesture.current?.stop();
      const g = startGesture(origin, { x: event.clientX, y: event.clientY }, {
        getState: () => latest.current.state,
        apply: (command) => act(command, origin),
        refused: (from, reason) => refuse(reason, from),
        onDrag: setDrag,
        setTimer: (fn, ms) => window.setTimeout(fn, ms),
        clearTimer: (handle) => window.clearTimeout(handle as number),
      });
      const point = (e: globalThis.PointerEvent): Point => ({ x: e.clientX, y: e.clientY });
      const onMove = (e: globalThis.PointerEvent) => g.move(point(e), locate(point(e)));
      const onUp = (e: globalThis.PointerEvent) => {
        stop();
        g.up(point(e), locate(point(e)));
      };
      const onCancel = () => {
        stop();
        g.cancel();
      };
      const stop = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        gesture.current = null;
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      gesture.current = {
        g,
        stop: () => {
          stop();
          g.cancel();
        },
      };
      try {
        (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
      } catch {
        // Capture is a nicety; the window listeners carry the gesture without it.
      }
    },
    [act, locate, refuse]
  );

  useEffect(() => () => gesture.current?.stop(), []);

  const focusCell = useCallback((cell: Cell2) => {
    setFocus(cell);
    cellRefs.current.get(cellKey(cell.row, cell.col))?.focus();
  }, []);

  /** Props for the board's wrapper (the keyboard and context-menu front-ends). */
  const gridProps = {
    ref: gridRef,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || readOnly) return;
      if (running) {
        if (e.key !== 'Tab') {
          e.preventDefault();
          latest.current.skipRun();
        }
        return;
      }
      const effect = keyEffect(e.key, latest.current.state, focus, moving);
      if (!effect) return;
      e.preventDefault();
      if (effect.focus) focusCell(effect.focus);
      if (effect.command) act(effect.command, { kind: 'cell', row: focus.row, col: focus.col });
      if (effect.moving !== undefined) setMoving(effect.moving);
      if (effect.run) latest.current.run();
    },
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault(); // AC-37: the browser menu never opens on the board
      if (readOnly) return;
      if (running) {
        latest.current.skipRun();
        return;
      }
      const target = (e.target as Element).closest<HTMLElement>('[data-cell]');
      const [row, col] = (target?.dataset.cell ?? '').split(':').map(Number);
      if (row === undefined || col === undefined || Number.isNaN(row) || Number.isNaN(col)) return;
      const command = removeCommand(latest.current.state, row, col);
      if (command) act(command);
    },
  };

  /** Props for one cell's button. */
  const cellProps = (row: number, col: number) => ({
    ref: (el: HTMLButtonElement | null) => {
      if (el) cellRefs.current.set(cellKey(row, col), el);
      else cellRefs.current.delete(cellKey(row, col));
    },
    tabIndex: focus.row === row && focus.col === col ? 0 : -1,
    onFocus: () => setFocus({ row, col }),
    onPointerDown: (e: PointerEvent) => {
      if (readOnly) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return; // right-click has its own path
      if (running) {
        e.preventDefault();
        latest.current.skipRun();
        return;
      }
      setFocus({ row, col });
      begin({ kind: 'cell', row, col }, e);
    },
    // Taps from assistive technology and Enter arrive as clicks with no pointer detail.
    onClick: (e: MouseEvent) => {
      if (e.detail !== 0 || readOnly) return;
      if (running) {
        latest.current.skipRun();
        return;
      }
      const command = tapCommand(latest.current.state, row, col);
      if (command) act(command, { kind: 'cell', row, col });
    },
    onKeyUp: (e: KeyboardEvent) => {
      if (e.key === ' ') e.preventDefault(); // Space acts on keydown; its keyup must not click
    },
  });

  /** Props for one tray slot's button. */
  const trayProps = (part: PartKind) => ({
    onPointerDown: (e: PointerEvent) => {
      if (readOnly || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (running) {
        latest.current.skipRun();
        return;
      }
      begin({ kind: 'tray', part }, e);
    },
    onClick: (e: MouseEvent) => {
      if (e.detail !== 0 || readOnly) return;
      act({ type: 'select', part });
    },
  });

  const isLifted = drag?.origin.kind === 'cell' ? { row: drag.origin.row, col: drag.origin.col } : null;
  const dropAt =
    drag && drag.target.kind === 'cell' ? { row: drag.target.row, col: drag.target.col, valid: drag.valid } : null;

  return {
    drag,
    feedback,
    focus,
    moving,
    liftedFrom: isLifted,
    dropAt,
    gridProps,
    cellProps,
    trayProps,
    hasPartAt: (row: number, col: number) => partAt(state, row, col) !== undefined,
  };
}
