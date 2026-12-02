import { describe, expect, it } from 'vitest';
import { BoardFormatError, checkPlacements, parseBoard } from './board';
import { bendSides, nextOrientation, splitterSides } from './parts';
import { put } from './testing';
import type { Placement } from './types';

describe('parseBoard', () => {
  it('reads every cell type and derives the emitter heading from its edge', () => {
    const board = parseBoard(['.a.#', 'c..A', '...C', '.a..']);
    expect(board.size).toBe(4);
    expect(board.cells[0]?.[1]).toEqual({ kind: 'emitter', colour: 'amber', fires: 'S' });
    expect(board.cells[1]?.[0]).toEqual({ kind: 'emitter', colour: 'cyan', fires: 'E' });
    expect(board.cells[3]?.[1]).toEqual({ kind: 'emitter', colour: 'amber', fires: 'N' });
    expect(board.cells[0]?.[3]).toEqual({ kind: 'blocked' });
    expect(board.cells[1]?.[3]).toEqual({ kind: 'target', colour: 'amber' });
    expect(board.cells[2]?.[3]).toEqual({ kind: 'target', colour: 'cyan' });
    expect(board.cells[1]?.[1]).toEqual({ kind: 'empty' });
  });

  it('fires West from the right edge', () => {
    expect(parseBoard(['...', '..a', '...']).cells[1]?.[2]).toEqual({
      kind: 'emitter',
      colour: 'amber',
      fires: 'W',
    });
  });

  it('rejects an emitter in a corner or in the interior', () => {
    expect(() => parseBoard(['a..', '...', '...'])).toThrow(BoardFormatError);
    expect(() => parseBoard(['...', '.a.', '...'])).toThrow(BoardFormatError);
  });

  it('rejects unknown characters, ragged rows and boards that are not square', () => {
    expect(() => parseBoard(['...', '.x.', '...'])).toThrow(/Unknown cell 'x'/);
    expect(() => parseBoard(['...', '..', '...'])).toThrow(BoardFormatError);
    expect(() => parseBoard(['....', '....', '....'])).toThrow(BoardFormatError);
    expect(() => parseBoard(['..', '..'])).toThrow(BoardFormatError);
  });
});

describe('checkPlacements', () => {
  const board = parseBoard(['.a.#', '...A', '....', '....']);
  const tray = { bend: 2, bridge: 1 };

  it('AC-14: accepts placements on Empty cells within the tray', () => {
    expect(checkPlacements(board, tray, [put(1, 1, 'bend', 2), put(2, 2, 'bridge')])).toEqual([]);
  });

  it('AC-14: rejects Blocked, Emitter and Target cells', () => {
    const issues = checkPlacements(board, tray, [
      put(0, 3, 'bend'),
      put(0, 1, 'bridge'),
      put(1, 3, 'bend'),
    ]);
    expect(issues).toEqual([
      { index: 0, code: 'not-empty-cell' },
      { index: 1, code: 'not-empty-cell' },
      { index: 2, code: 'not-empty-cell' },
    ]);
  });

  it('AC-14: rejects a second part on one cell, reporting the later one', () => {
    expect(
      checkPlacements(board, tray, [put(1, 1, 'bend'), put(1, 1, 'bridge')])
    ).toEqual([{ index: 1, code: 'duplicate-cell' }]);
  });

  it('AC-14: rejects more of a part than the tray holds, and parts the tray lacks', () => {
    const three = [put(1, 0, 'bend'), put(1, 1, 'bend'), put(1, 2, 'bend')];
    expect(checkPlacements(board, tray, three)).toEqual([{ index: 2, code: 'over-tray' }]);
    expect(checkPlacements(board, tray, [put(1, 1, 'inverter')])).toEqual([
      { index: 0, code: 'over-tray' },
    ]);
  });

  it('AC-14: rejects cells off the board, bad orientations and unknown parts', () => {
    const bad = [
      put(4, 0, 'bend'),
      put(0, -1, 'bend'),
      { row: 1.5, col: 1, part: 'bend', orientation: 0 },
      { row: 1, col: 1, part: 'bend', orientation: 4 },
      { row: 2, col: 2, part: 'bridge', orientation: 1 },
      { row: 2, col: 1, part: 'wire', orientation: 0 },
    ] as unknown as Placement[];
    expect(checkPlacements(board, { bend: 9, bridge: 9, wire: 9 } as never, bad)).toEqual([
      { index: 0, code: 'out-of-bounds' },
      { index: 1, code: 'out-of-bounds' },
      { index: 2, code: 'out-of-bounds' },
      { index: 3, code: 'bad-orientation' },
      { index: 4, code: 'bad-orientation' },
      { index: 5, code: 'unknown-part' },
    ]);
  });
});

describe('orientations', () => {
  it('encodes Bend 0..3 as W-S, N-W, E-N, S-E', () => {
    expect([0, 1, 2, 3].map((o) => bendSides(o as 0).join('-'))).toEqual([
      'W-S',
      'N-W',
      'E-N',
      'S-E',
    ]);
  });

  it('encodes Splitter 0..3 as input W, N, E, S with the perpendicular outputs', () => {
    const sides = [0, 1, 2, 3].map((o) => splitterSides(o as 0));
    expect(sides.map((s) => s.input)).toEqual(['W', 'N', 'E', 'S']);
    expect(sides.map((s) => [...s.outputs].join(''))).toEqual(['NS', 'EW', 'NS', 'EW']);
  });

  it('nextOrientation adds 1 modulo 4 for Bend and Splitter and returns 0 for the rest', () => {
    expect(nextOrientation('bend', 0)).toBe(1);
    expect(nextOrientation('bend', 3)).toBe(0);
    expect(nextOrientation('splitter', 2)).toBe(3);
    expect(nextOrientation('bridge', 0)).toBe(0);
    expect(nextOrientation('inverter', 3)).toBe(0);
  });
});
