import type { Orientation, PartKind } from '../../../shared/engine';
import type { BoardCommand, BoardState, Refusal } from '../board-state';
import { partAt, refusal, remaining } from '../board-state';
import { LONG_PRESS_MS, removeCommand, tapCommand } from './tap';

/** A press becomes a drag once the pointer travels this far (AC-108). */
export const DRAG_THRESHOLD_PX = 8;

export interface Point {
  x: number;
  y: number;
}

/** Where a press started. */
export type DragOrigin =
  | { kind: 'cell'; row: number; col: number }
  | { kind: 'tray'; part: PartKind };

/** What is under the pointer. */
export type DropTarget = { kind: 'cell'; row: number; col: number } | { kind: 'off-board' };

/** What the screen draws while a drag is live. */
export interface DragView {
  origin: DragOrigin;
  part: PartKind;
  orientation: Orientation;
  point: Point;
  target: DropTarget;
  /** Whether releasing here would change the board. */
  valid: boolean;
}

export interface GestureDeps {
  getState: () => BoardState;
  /** Sends a legal command to the board. */
  apply: (command: BoardCommand) => void;
  /** A tap or drop changed nothing; the screen shakes the origin. */
  refused: (origin: DragOrigin, reason: Refusal) => void;
  onDrag: (view: DragView | null) => void;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

export interface Gesture {
  move(point: Point, target: DropTarget): void;
  up(point: Point, target: DropTarget): void;
  cancel(): void;
}

type Phase = 'pressed' | 'dragging' | 'held' | 'moved-away' | 'done';

/** The command a drop would send, or null when the origin cannot be dropped there. */
function dropCommand(origin: DragOrigin, target: DropTarget): BoardCommand | null {
  if (origin.kind === 'tray') {
    return target.kind === 'cell'
      ? { type: 'place', row: target.row, col: target.col, part: origin.part }
      : null;
  }
  if (target.kind === 'off-board') return { type: 'remove', row: origin.row, col: origin.col };
  return {
    type: 'move',
    from: { row: origin.row, col: origin.col },
    to: { row: target.row, col: target.col },
  };
}

/**
 * Drag front-end over one pointer press. Tap, hold and drag never conflict:
 * before the pointer travels 8 px, release is a tap and a still 450 ms press on
 * a placed part removes it; from 8 px on it is a drag and neither fires. A
 * drag from the tray places, a drag of a placed part moves it, and dropping a
 * placed part off the board removes it. Anything else snaps back with a refusal.
 */
export function startGesture(origin: DragOrigin, start: Point, deps: GestureDeps): Gesture {
  let phase: Phase = 'pressed';
  let timer: unknown = null;

  const initial = deps.getState();
  const placed = origin.kind === 'cell' ? partAt(initial, origin.row, origin.col) : undefined;
  const dragPart: PartKind | null =
    origin.kind === 'tray'
      ? remaining(initial, origin.part) > 0
        ? origin.part
        : null // a part with count 0 starts no drag (AC-34)
      : (placed?.part ?? null);
  const dragOrientation: Orientation = placed?.orientation ?? 0;

  if (placed && origin.kind === 'cell') {
    const { row, col } = origin;
    timer = deps.setTimer(() => {
      timer = null;
      if (phase !== 'pressed') return;
      const command = removeCommand(deps.getState(), row, col);
      if (command) {
        phase = 'held';
        deps.apply(command);
      }
    }, LONG_PRESS_MS);
  }

  const stopTimer = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };

  const view = (point: Point, target: DropTarget): DragView => {
    const command = dropCommand(origin, target);
    return {
      origin,
      part: dragPart as PartKind,
      orientation: dragOrientation,
      point,
      target,
      valid: command !== null && refusal(deps.getState(), command) === null,
    };
  };

  return {
    move(point, target) {
      if (phase === 'pressed') {
        if (Math.hypot(point.x - start.x, point.y - start.y) < DRAG_THRESHOLD_PX) return;
        stopTimer();
        phase = dragPart === null ? 'moved-away' : 'dragging';
      }
      if (phase === 'dragging') deps.onDrag(view(point, target));
    },
    up(_point, target) {
      stopTimer();
      const was = phase;
      phase = 'done';
      if (was === 'pressed') {
        const state = deps.getState();
        const command =
          origin.kind === 'tray'
            ? ({ type: 'select', part: origin.part } as const)
            : tapCommand(state, origin.row, origin.col);
        if (!command) return;
        const reason = refusal(state, command);
        if (reason === null) deps.apply(command);
        else deps.refused(origin, reason);
      } else if (was === 'dragging') {
        deps.onDrag(null);
        const command = dropCommand(origin, target);
        const reason = command ? refusal(deps.getState(), command) : 'not-empty';
        if (command && reason === null) deps.apply(command);
        else deps.refused(origin, reason ?? 'not-empty');
      }
    },
    cancel() {
      stopTimer();
      if (phase === 'dragging') deps.onDrag(null);
      phase = 'done';
    },
  };
}
