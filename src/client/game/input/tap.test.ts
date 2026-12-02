import { describe, expect, it } from 'vitest';
import { createBoardState, reduce } from '../board-state';
import type { BoardState } from '../board-state';
import { keyEffect, removeCommand, tapCommand } from './tap';

const ROWS = ['...#..', '.A....', 'a....A', '......', '......', '......'];
const TRAY = { bend: 2, splitter: 1, bridge: 1 };
const fresh = (): BoardState => createBoardState(ROWS, TRAY);

describe('tap front-end', () => {
  it('AC-30 a tap on an Empty cell places the selected part', () => {
    expect(tapCommand(fresh(), 3, 3)).toEqual({ type: 'place', row: 3, col: 3, part: 'bend' });
  });

  it('AC-31 a tap on a placed part rotates it, whichever part is selected', () => {
    let state = reduce(fresh(), { type: 'place', row: 3, col: 3, part: 'bend' });
    state = reduce(state, { type: 'select', part: 'bridge' });
    expect(tapCommand(state, 3, 3)).toEqual({ type: 'rotate', row: 3, col: 3 });
  });

  it('AC-33 hold and right-click remove only where a part sits', () => {
    const state = reduce(fresh(), { type: 'place', row: 3, col: 3, part: 'bend' });
    expect(removeCommand(state, 3, 3)).toEqual({ type: 'remove', row: 3, col: 3 });
    expect(removeCommand(state, 4, 4)).toBeNull();
  });
});

describe('keyboard front-end', () => {
  const focus = { row: 3, col: 3 };

  it('AC-38 arrows move the focus cell and stop at the board edge', () => {
    expect(keyEffect('ArrowRight', fresh(), focus, null)).toEqual({ focus: { row: 3, col: 4 } });
    expect(keyEffect('ArrowUp', fresh(), { row: 0, col: 2 }, null)).toEqual({
      focus: { row: 0, col: 2 },
    });
    expect(keyEffect('ArrowLeft', fresh(), { row: 2, col: 0 }, null)).toEqual({
      focus: { row: 2, col: 0 },
    });
  });

  it('AC-38 Enter and Space place, then rotate', () => {
    const placed = keyEffect('Enter', fresh(), focus, null);
    expect(placed?.command).toEqual({ type: 'place', row: 3, col: 3, part: 'bend' });
    const state = reduce(fresh(), { type: 'place', row: 3, col: 3, part: 'bend' });
    expect(keyEffect(' ', state, focus, null)?.command).toEqual({ type: 'rotate', row: 3, col: 3 });
  });

  it('AC-38 Delete and Backspace remove the part under focus', () => {
    const state = reduce(fresh(), { type: 'place', row: 3, col: 3, part: 'bend' });
    expect(keyEffect('Delete', state, focus, null)?.command).toEqual({
      type: 'remove',
      row: 3,
      col: 3,
    });
    expect(keyEffect('Backspace', state, focus, null)?.command?.type).toBe('remove');
  });

  it('AC-38 number keys select the tray part with that number, and R runs', () => {
    expect(keyEffect('2', fresh(), focus, null)?.command).toEqual({
      type: 'select',
      part: 'splitter',
    });
    expect(keyEffect('4', fresh(), focus, null)).toEqual({}); // no fourth part in this tray
    expect(keyEffect('r', fresh(), focus, null)).toEqual({ run: true });
  });

  it('AC-109 M picks up a part, Enter drops it on the focused Empty cell', () => {
    const state = reduce(fresh(), { type: 'place', row: 3, col: 3, part: 'bend' });
    expect(keyEffect('m', state, focus, null)).toEqual({ moving: focus });
    const drop = keyEffect('Enter', state, { row: 4, col: 4 }, focus);
    expect(drop).toEqual({
      command: { type: 'move', from: focus, to: { row: 4, col: 4 } },
      moving: null,
    });
  });

  it('AC-109 an illegal drop stays in move mode, and Escape cancels with nothing changed', () => {
    const state = reduce(fresh(), { type: 'place', row: 3, col: 3, part: 'bend' });
    const onTarget = keyEffect('Enter', state, { row: 1, col: 1 }, focus);
    expect(onTarget?.moving).toBeUndefined();
    expect(onTarget?.command?.type).toBe('move');
    expect(keyEffect('Escape', state, focus, focus)).toEqual({ moving: null });
    expect(keyEffect('Escape', state, focus, null)).toBeNull();
  });

  it('M does nothing on a cell with no part, and unknown keys fall through', () => {
    expect(keyEffect('m', fresh(), focus, null)).toEqual({});
    expect(keyEffect('Tab', fresh(), focus, null)).toBeNull();
  });
});
