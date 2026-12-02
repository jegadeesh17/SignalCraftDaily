import { describe, expect, it } from 'vitest';
import {
  createBoardState,
  defaultSelection,
  partAt,
  reduce,
  refusal,
  remaining,
} from './board-state';
import type { BoardState } from './board-state';

// A 6x6 board with one blocked cell (0,3), an emitter (2,0) and targets (1,1) and (2,5).
const ROWS = ['...#..', '.A....', 'a....A', '......', '......', '......'];
const TRAY = { bend: 2, splitter: 1, bridge: 1 };

function fresh(): BoardState {
  return createBoardState(ROWS, TRAY);
}

describe('board state: tray and selection', () => {
  it('AC-29 selects Bend by default and lists remaining counts', () => {
    const state = fresh();
    expect(state.selected).toBe('bend');
    expect(remaining(state, 'bend')).toBe(2);
    expect(remaining(state, 'splitter')).toBe(1);
  });

  it('AC-29 selects the first tray part when the tray has no Bend', () => {
    expect(defaultSelection({ inverter: 1, splitter: 2 })).toBe('splitter');
    expect(createBoardState(ROWS, { bridge: 1 }).selected).toBe('bridge');
  });

  it('refuses to select a part the puzzle does not hand out', () => {
    const state = fresh();
    expect(refusal(state, { type: 'select', part: 'inverter' })).toBe('not-in-tray');
    expect(reduce(state, { type: 'select', part: 'inverter' })).toBe(state);
  });
});

describe('board state: place', () => {
  it('AC-30 places the part in its default orientation and lowers the count', () => {
    const next = reduce(fresh(), { type: 'place', row: 3, col: 2, part: 'bend' });
    expect(partAt(next, 3, 2)).toEqual({ row: 3, col: 2, part: 'bend', orientation: 0 });
    expect(remaining(next, 'bend')).toBe(1);
  });

  it('AC-36 places nothing on a blocked, emitter or target cell', () => {
    const state = fresh();
    for (const [row, col] of [
      [0, 3],
      [2, 0],
      [1, 1],
    ] as const) {
      const command = { type: 'place', row, col, part: 'bend' } as const;
      expect(refusal(state, command)).toBe('not-empty');
      expect(reduce(state, command)).toBe(state);
    }
  });

  it('refuses an off-board cell', () => {
    expect(refusal(fresh(), { type: 'place', row: 6, col: 0, part: 'bend' })).toBe('not-empty');
    expect(refusal(fresh(), { type: 'place', row: -1, col: 2, part: 'bend' })).toBe('not-empty');
  });

  it('refuses an occupied cell', () => {
    const once = reduce(fresh(), { type: 'place', row: 3, col: 2, part: 'bend' });
    expect(refusal(once, { type: 'place', row: 3, col: 2, part: 'splitter' })).toBe('occupied');
  });

  it('AC-34 refuses a part whose count is 0 and AC-35 re-enables it after a removal', () => {
    let state = reduce(fresh(), { type: 'place', row: 3, col: 0, part: 'splitter' });
    expect(remaining(state, 'splitter')).toBe(0);
    const again = { type: 'place', row: 3, col: 1, part: 'splitter' } as const;
    expect(refusal(state, again)).toBe('none-left');
    expect(reduce(state, again)).toBe(state);

    state = reduce(state, { type: 'remove', row: 3, col: 0 });
    expect(remaining(state, 'splitter')).toBe(1);
    expect(refusal(state, again)).toBeNull();
  });
});

describe('board state: rotate', () => {
  it('AC-31 rotates a Bend a quarter turn clockwise without touching counts', () => {
    let state = reduce(fresh(), { type: 'place', row: 3, col: 2, part: 'bend' });
    const before = remaining(state, 'bend');
    state = reduce(state, { type: 'rotate', row: 3, col: 2 });
    expect(partAt(state, 3, 2)?.orientation).toBe(1);
    expect(remaining(state, 'bend')).toBe(before);
    for (let i = 0; i < 3; i++) state = reduce(state, { type: 'rotate', row: 3, col: 2 });
    expect(partAt(state, 3, 2)?.orientation).toBe(0);
  });

  it('AC-31 rotates a Splitter whichever part is selected', () => {
    let state = reduce(fresh(), { type: 'place', row: 3, col: 2, part: 'splitter' });
    state = reduce(state, { type: 'select', part: 'bend' });
    state = reduce(state, { type: 'rotate', row: 3, col: 2 });
    expect(partAt(state, 3, 2)?.orientation).toBe(1);
  });

  it('AC-32 leaves a Bridge unchanged and reports it as not rotatable', () => {
    const state = reduce(fresh(), { type: 'place', row: 3, col: 2, part: 'bridge' });
    expect(refusal(state, { type: 'rotate', row: 3, col: 2 })).toBe('not-rotatable');
    expect(reduce(state, { type: 'rotate', row: 3, col: 2 })).toBe(state);
  });

  it('does nothing on a cell with no part', () => {
    const state = fresh();
    expect(refusal(state, { type: 'rotate', row: 4, col: 4 })).toBe('no-part');
  });
});

describe('board state: move and remove', () => {
  const placed = (): BoardState => {
    let state = reduce(fresh(), { type: 'place', row: 3, col: 2, part: 'bend' });
    state = reduce(state, { type: 'rotate', row: 3, col: 2 });
    return reduce(state, { type: 'rotate', row: 3, col: 2 });
  };

  it('AC-105 moves a part to an empty cell, keeping orientation and counts', () => {
    const state = placed();
    const next = reduce(state, { type: 'move', from: { row: 3, col: 2 }, to: { row: 4, col: 4 } });
    expect(partAt(next, 3, 2)).toBeUndefined();
    expect(partAt(next, 4, 4)).toEqual({ row: 4, col: 4, part: 'bend', orientation: 2 });
    expect(remaining(next, 'bend')).toBe(remaining(state, 'bend'));
  });

  it('AC-107 refuses a move onto a blocked, target, emitter or occupied cell', () => {
    let state = reduce(placed(), { type: 'place', row: 5, col: 5, part: 'bend' });
    for (const to of [
      { row: 0, col: 3 },
      { row: 1, col: 1 },
      { row: 2, col: 0 },
      { row: 5, col: 5 },
    ]) {
      const command = { type: 'move', from: { row: 3, col: 2 }, to } as const;
      expect(refusal(state, command)).not.toBeNull();
      expect(reduce(state, command)).toBe(state);
    }
    state = reduce(state, { type: 'remove', row: 5, col: 5 });
    expect(partAt(state, 3, 2)).toBeDefined();
  });

  it('refuses to move a part onto itself or to move an absent part', () => {
    const state = placed();
    expect(refusal(state, { type: 'move', from: { row: 3, col: 2 }, to: { row: 3, col: 2 } })).toBe(
      'same-cell'
    );
    expect(refusal(state, { type: 'move', from: { row: 0, col: 0 }, to: { row: 1, col: 0 } })).toBe(
      'no-part'
    );
  });

  it('AC-33 removes a part and returns it to the tray', () => {
    const state = placed();
    const next = reduce(state, { type: 'remove', row: 3, col: 2 });
    expect(partAt(next, 3, 2)).toBeUndefined();
    expect(remaining(next, 'bend')).toBe(remaining(state, 'bend') + 1);
  });
});

describe('board state: clear and restore', () => {
  it('AC-39 clears every part and restores every count', () => {
    let state = reduce(fresh(), { type: 'place', row: 3, col: 2, part: 'bend' });
    state = reduce(state, { type: 'place', row: 4, col: 2, part: 'splitter' });
    state = reduce(state, { type: 'clear' });
    expect(state.placements).toEqual([]);
    expect(remaining(state, 'bend')).toBe(2);
    expect(remaining(state, 'splitter')).toBe(1);
  });

  it('AC-61 restores saved placements and tray counts', () => {
    const saved = [{ row: 3, col: 2, part: 'bend', orientation: 1 }] as const;
    const state = createBoardState(ROWS, TRAY, saved);
    expect(partAt(state, 3, 2)?.orientation).toBe(1);
    expect(remaining(state, 'bend')).toBe(1);
  });

  it('ignores saved placements that do not fit the puzzle', () => {
    const overTray = [
      { row: 3, col: 0, part: 'splitter', orientation: 0 },
      { row: 3, col: 1, part: 'splitter', orientation: 0 },
    ] as const;
    expect(createBoardState(ROWS, TRAY, overTray).placements).toEqual([]);
    const onTarget = [{ row: 1, col: 1, part: 'bend', orientation: 0 }] as const;
    expect(createBoardState(ROWS, TRAY, onTarget).placements).toEqual([]);
  });
});
