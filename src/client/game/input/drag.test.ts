import { describe, expect, it, vi } from 'vitest';
import { createBoardState, reduce } from '../board-state';
import type { BoardCommand, BoardState, Refusal } from '../board-state';
import { startGesture } from './drag';
import type { DragOrigin, DragView, GestureDeps } from './drag';
import { LONG_PRESS_MS } from './tap';

const ROWS = ['...#..', '.A....', 'a....A', '......', '......', '......'];
const TRAY = { bend: 2, splitter: 1 };

interface Harness {
  deps: GestureDeps;
  state: () => BoardState;
  applied: BoardCommand[];
  refused: { origin: DragOrigin; reason: Refusal }[];
  drags: (DragView | null)[];
}

/** Runs gestures against a live board state with fake timers, as the screen does. */
function harness(initial: BoardState): Harness {
  let current = initial;
  const applied: BoardCommand[] = [];
  const refused: Harness['refused'] = [];
  const drags: Harness['drags'] = [];
  return {
    state: () => current,
    applied,
    refused,
    drags,
    deps: {
      getState: () => current,
      apply: (command) => {
        applied.push(command);
        current = reduce(current, command);
      },
      refused: (origin, reason) => refused.push({ origin, reason }),
      onDrag: (view) => drags.push(view),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
  };
}

const at = (x: number, y: number) => ({ x, y });
const cell = (row: number, col: number) => ({ kind: 'cell', row, col }) as const;
const OFF = { kind: 'off-board' } as const;

describe('drag front-end', () => {
  it('AC-104 dragging from the tray onto an Empty cell emits place', () => {
    const h = harness(createBoardState(ROWS, TRAY));
    const g = startGesture({ kind: 'tray', part: 'splitter' }, at(0, 0), h.deps);
    g.move(at(30, 30), cell(3, 3));
    g.up(at(30, 30), cell(3, 3));
    expect(h.applied).toEqual([{ type: 'place', row: 3, col: 3, part: 'splitter' }]);
    expect(h.drags.at(-1)).toBeNull();
  });

  it('AC-105 dragging a placed part onto an Empty cell emits move', () => {
    const h = harness(reduce(createBoardState(ROWS, TRAY), { type: 'place', row: 3, col: 3, part: 'bend' }));
    h.applied.length = 0;
    const g = startGesture({ kind: 'cell', row: 3, col: 3 }, at(0, 0), h.deps);
    g.move(at(40, 0), cell(3, 5));
    g.up(at(40, 0), cell(3, 5));
    expect(h.applied).toEqual([
      { type: 'move', from: { row: 3, col: 3 }, to: { row: 3, col: 5 } },
    ]);
  });

  it('AC-106 dropping a placed part off the board emits remove', () => {
    const h = harness(reduce(createBoardState(ROWS, TRAY), { type: 'place', row: 3, col: 3, part: 'bend' }));
    h.applied.length = 0;
    const g = startGesture({ kind: 'cell', row: 3, col: 3 }, at(0, 0), h.deps);
    g.move(at(0, 80), OFF);
    g.up(at(0, 80), OFF);
    expect(h.applied).toEqual([{ type: 'remove', row: 3, col: 3 }]);
  });

  it('AC-107 a drop on a blocked, target or occupied cell snaps back and changes nothing', () => {
    let state = reduce(createBoardState(ROWS, TRAY), { type: 'place', row: 3, col: 3, part: 'bend' });
    state = reduce(state, { type: 'place', row: 4, col: 4, part: 'bend' });
    for (const target of [cell(0, 3), cell(1, 1), cell(4, 4)]) {
      const h = harness(state);
      const g = startGesture({ kind: 'cell', row: 3, col: 3 }, at(0, 0), h.deps);
      g.move(at(20, 20), target);
      expect(h.drags.at(-1)?.valid).toBe(false);
      g.up(at(20, 20), target);
      expect(h.applied).toEqual([]);
      expect(h.refused).toHaveLength(1);
    }
  });

  it('AC-107 a tray drag dropped off the board snaps back', () => {
    const h = harness(createBoardState(ROWS, TRAY));
    const g = startGesture({ kind: 'tray', part: 'bend' }, at(0, 0), h.deps);
    g.move(at(0, -90), OFF);
    g.up(at(0, -90), OFF);
    expect(h.applied).toEqual([]);
    expect(h.refused).toHaveLength(1);
  });

  it('marks a drop target valid only when releasing there would change the board', () => {
    const h = harness(createBoardState(ROWS, TRAY));
    const g = startGesture({ kind: 'tray', part: 'bend' }, at(0, 0), h.deps);
    g.move(at(20, 20), cell(3, 3));
    expect(h.drags.at(-1)?.valid).toBe(true);
    g.move(at(25, 25), cell(0, 3));
    expect(h.drags.at(-1)?.valid).toBe(false);
  });

  it('AC-34 a part at count 0 starts no drag and places nothing', () => {
    let state = reduce(createBoardState(ROWS, TRAY), { type: 'place', row: 3, col: 0, part: 'splitter' });
    state = reduce(state, { type: 'select', part: 'bend' });
    const h = harness(state);
    const g = startGesture({ kind: 'tray', part: 'splitter' }, at(0, 0), h.deps);
    g.move(at(40, 40), cell(3, 3));
    g.up(at(40, 40), cell(3, 3));
    expect(h.drags).toEqual([]);
    expect(h.applied).toEqual([]);
  });
});

describe('tap, hold and drag never conflict (AC-108)', () => {
  it('a still release on a placed part is a tap that rotates it', () => {
    const h = harness(reduce(createBoardState(ROWS, TRAY), { type: 'place', row: 3, col: 3, part: 'bend' }));
    h.applied.length = 0;
    const g = startGesture({ kind: 'cell', row: 3, col: 3 }, at(10, 10), h.deps);
    g.move(at(13, 12), cell(3, 3)); // 3.6 px: still a tap
    g.up(at(13, 12), cell(3, 3));
    expect(h.applied).toEqual([{ type: 'rotate', row: 3, col: 3 }]);
  });

  it('a still 450 ms press removes the part, and the release then does nothing', () => {
    vi.useFakeTimers();
    try {
      const h = harness(reduce(createBoardState(ROWS, TRAY), { type: 'place', row: 3, col: 3, part: 'bend' }));
      h.applied.length = 0;
      const g = startGesture({ kind: 'cell', row: 3, col: 3 }, at(10, 10), h.deps);
      vi.advanceTimersByTime(LONG_PRESS_MS - 1);
      expect(h.applied).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(h.applied).toEqual([{ type: 'remove', row: 3, col: 3 }]);
      g.up(at(10, 10), cell(3, 3));
      expect(h.applied).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('moving 8 px or more becomes a drag: no rotate and no long-press removal fire', () => {
    vi.useFakeTimers();
    try {
      const h = harness(reduce(createBoardState(ROWS, TRAY), { type: 'place', row: 3, col: 3, part: 'bend' }));
      h.applied.length = 0;
      const g = startGesture({ kind: 'cell', row: 3, col: 3 }, at(10, 10), h.deps);
      g.move(at(18, 10), cell(3, 3)); // exactly 8 px
      vi.advanceTimersByTime(LONG_PRESS_MS * 2);
      g.up(at(18, 10), cell(3, 3)); // dropped back on itself
      expect(h.applied).toEqual([]);
      expect(h.refused).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a tap on the tray selects the part', () => {
    const h = harness(createBoardState(ROWS, TRAY));
    const g = startGesture({ kind: 'tray', part: 'splitter' }, at(0, 0), h.deps);
    g.up(at(0, 0), OFF);
    expect(h.applied).toEqual([{ type: 'select', part: 'splitter' }]);
  });

  it('a tap on an Empty cell places the selected part, and on a blocked cell is refused', () => {
    const h = harness(createBoardState(ROWS, TRAY));
    startGesture({ kind: 'cell', row: 3, col: 3 }, at(0, 0), h.deps).up(at(0, 0), cell(3, 3));
    expect(h.applied).toEqual([{ type: 'place', row: 3, col: 3, part: 'bend' }]);
    startGesture({ kind: 'cell', row: 0, col: 3 }, at(0, 0), h.deps).up(at(0, 0), cell(0, 3));
    expect(h.refused[0]?.reason).toBe('not-empty');
  });

  it('cancel drops a live drag without touching the board', () => {
    const h = harness(createBoardState(ROWS, TRAY));
    const g = startGesture({ kind: 'tray', part: 'bend' }, at(0, 0), h.deps);
    g.move(at(30, 30), cell(3, 3));
    g.cancel();
    expect(h.drags.at(-1)).toBeNull();
    expect(h.applied).toEqual([]);
  });
});
