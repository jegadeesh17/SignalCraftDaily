import { describe, expect, it } from 'vitest';
import { propagate } from './run';
import { put, run } from './testing';
import type { Orientation, PartKind, Pulse } from './types';

describe('stepping and parts', () => {
  it('AC-1: an Amber pulse crosses Empty cells and lights an Amber target', () => {
    const trace = run(['...', 'a.A', '...']);
    expect(trace.targets).toEqual([
      { row: 1, col: 2, colour: 'amber', lit: true, wrongHit: false },
    ]);
    expect(trace.solved).toBe(true);
    expect(trace.partsUsed).toBe(0);
  });

  it('AC-2: a Bend joining West and South turns an East pulse to the South', () => {
    const trace = run(['...', 'a..', '...'], [put(1, 1, 'bend', 0)]);
    expect(trace.frames[1]).toEqual([
      { row: 1, col: 1, heading: 'S', colour: 'amber' },
    ]);
    expect(trace.frames[2]).toEqual([
      { row: 2, col: 1, heading: 'S', colour: 'amber' },
    ]);
  });

  it('AC-2: every Bend orientation joins its two sides in both directions', () => {
    // [orientation, heading in, heading out] for W-S, N-W, E-N, S-E
    const cases = [
      [0, 'E', 'S'], [0, 'N', 'W'],
      [1, 'S', 'W'], [1, 'E', 'N'],
      [2, 'W', 'N'], [2, 'S', 'E'],
      [3, 'N', 'E'], [3, 'W', 'S'],
    ] as const;
    // Emitters on each edge midpoint of a 5x5 board feed the Bend at the centre.
    const rows = ['..a..', '.....', 'a...a', '.....', '..a..'];
    const fires = { S: [0, 2], W: [2, 4], N: [4, 2], E: [2, 0] } as const;
    for (const [orientation, headingIn, headingOut] of cases) {
      const emitter = fires[headingIn];
      const only = rows.map((line, r) =>
        Array.from(line, (ch, c) =>
          ch === 'a' && !(r === emitter[0] && c === emitter[1]) ? '.' : ch
        ).join('')
      );
      const trace = run(only, [put(2, 2, 'bend', orientation)]);
      expect(trace.frames[2], `orientation ${orientation} entry ${headingIn}`).toEqual([
        { row: 2, col: 2, heading: headingOut, colour: 'amber' },
      ]);
    }
  });

  it('AC-3: a pulse entering a Bend through a non-joined side leaks there, and the run can still solve', () => {
    const rows = ['....', 'a..A', 'a...', '....'];
    const trace = run(rows, [put(2, 1, 'bend', 3)]); // S-E: an East pulse hits its back
    expect(trace.ends).toContainEqual({
      row: 2, col: 1, heading: 'E', colour: 'amber', step: 1, reason: 'leak-part',
    });
    expect(trace.solved).toBe(true);
  });

  it('AC-4: a Splitter with input West sends an East pulse North and South', () => {
    const trace = run(['.A.', 'a..', '.A.'], [put(1, 1, 'splitter', 0)]);
    expect(trace.frames[1]).toEqual([
      { row: 1, col: 1, heading: 'N', colour: 'amber' },
      { row: 1, col: 1, heading: 'S', colour: 'amber' },
    ]);
    expect(trace.solved).toBe(true);
  });

  it('AC-4: the other Splitter orientations take input North, East and South', () => {
    const rows = ['.a.', 'a.a', '.a.'];
    const expected = [
      [0, 'E', ['N', 'S']],
      [1, 'S', ['E', 'W']],
      [2, 'W', ['N', 'S']],
      [3, 'N', ['E', 'W']],
    ] as const;
    const emitters = { E: [1, 0], S: [0, 1], W: [1, 2], N: [2, 1] } as const;
    for (const [orientation, heading, outputs] of expected) {
      const [er, ec] = emitters[heading];
      const board = rows.map((line, r) =>
        Array.from(line, (ch, c) => (ch === 'a' && !(r === er && c === ec) ? '.' : ch)).join('')
      );
      const trace = run(board, [put(1, 1, 'splitter', orientation)]);
      expect(trace.frames[1]?.map((p) => p.heading).sort()).toEqual([...outputs].sort());
    }
  });

  it('AC-5: a Splitter ends pulses that enter through any other side', () => {
    const trace = run(['.a.', '..a', '.a.'], [put(1, 1, 'splitter', 0)]);
    expect(trace.frames).toHaveLength(1);
    expect(trace.ends.map((e) => [e.reason, e.heading]).sort()).toEqual([
      ['leak-part', 'N'],
      ['leak-part', 'S'],
      ['leak-part', 'W'],
    ]);
  });

  it('AC-6: an Inverter swaps the colour of a pulse from any side', () => {
    const cases: [string[], string][] = [
      [['...', 'a.C', '...'], 'amber to cyan, from the West'],
      [['...', 'c.A', '...'], 'cyan to amber, from the West'],
      [['.a.', '...', '.C.'], 'amber to cyan, from the North'],
      [['.c.', '...', '.A.'], 'cyan to amber, from the North'],
      [['...', 'C.a', '...'], 'amber to cyan, from the East'],
      [['.C.', '...', '.a.'], 'amber to cyan, from the South'],
    ];
    for (const [rows, label] of cases) {
      const trace = run(rows, [put(1, 1, 'inverter')]);
      expect(trace.solved, label).toBe(true);
    }
  });

  it('AC-7: a Bridge carries a horizontal and a vertical pulse without a short', () => {
    const rows = ['.a.', 'c.C', '.A.'];
    const trace = run(rows, [put(1, 1, 'bridge')]);
    expect(trace.shorts).toEqual([]);
    expect(trace.solved).toBe(true);
  });

  it('AC-8: an Empty cell crossed on both axes is shorted even when every target is lit', () => {
    const trace = run(['.a.', 'a.A', '.A.']);
    expect(trace.targets.every((t) => t.lit)).toBe(true);
    expect(trace.shorts).toEqual([{ row: 1, col: 1, channel: 'single', cause: 'axes' }]);
    expect(trace.solved).toBe(false);
  });

  it('AC-8: an Inverter crossed on both axes is shorted', () => {
    const trace = run(['.a.', 'a.C', '.C.'], [put(1, 1, 'inverter')]);
    expect(trace.shorts).toEqual([{ row: 1, col: 1, channel: 'single', cause: 'axes' }]);
    expect(trace.solved).toBe(false);
  });

  it('AC-9: a channel entered by both colours is shorted (Empty, Bend and Bridge)', () => {
    const empty = run(['...', 'a.c', '...']);
    expect(empty.shorts).toEqual([{ row: 1, col: 1, channel: 'single', cause: 'colours' }]);

    // East-moving Amber enters the Bend through West, North-moving Cyan through South.
    const bend = run(['...', 'a..', '.c.'], [put(1, 1, 'bend', 0)]);
    expect(bend.shorts).toEqual([{ row: 1, col: 1, channel: 'single', cause: 'colours' }]);

    const bridge = run(['...', 'a.c', '...'], [put(1, 1, 'bridge')]);
    expect(bridge.shorts).toEqual([{ row: 1, col: 1, channel: 'horizontal', cause: 'colours' }]);
    expect(bridge.solved).toBe(false);
  });

  it('opposite directions on one axis with the same colour do not short', () => {
    const trace = run(['...', 'a.a', '...']);
    expect(trace.shorts).toEqual([]);
  });

  it('AC-103: two pulses ending in one Blocked cell, or at the back of a Bend, are not shorts', () => {
    const blocked = run(['.a.', 'a#.', '...']);
    expect(blocked.ends.filter((e) => e.reason === 'leak-blocked')).toHaveLength(2);
    expect(blocked.shorts).toEqual([]);

    // Cyan hits the back of the Bend while Amber passes through it.
    const bend = run(['.c.', 'a..', '...'], [put(1, 1, 'bend', 0)]);
    expect(bend.ends).toContainEqual(
      expect.objectContaining({ row: 1, col: 1, colour: 'cyan', reason: 'leak-part' })
    );
    expect(bend.shorts).toEqual([]);
  });

  it('AC-10: a target hit by the other colour is a wrong hit, even if a match also arrived', () => {
    const trace = run(['.a.', 'cA.', '...']);
    expect(trace.targets).toEqual([
      { row: 1, col: 1, colour: 'amber', lit: false, wrongHit: true },
    ]);
    expect(trace.solved).toBe(false);
  });

  it('AC-11: pulses leaving the board, entering Blocked cells or Emitters are leaks with a stop position', () => {
    const edge = run(['....', 'a..A', 'a...', '....']);
    expect(edge.ends).toContainEqual({
      row: 2, col: 3, heading: 'E', colour: 'amber', step: 4, reason: 'leak-edge',
    });
    expect(edge.solved).toBe(true);

    const blocked = run(['....', 'a..A', '.#..', '.a..']);
    expect(blocked.ends).toContainEqual({
      row: 2, col: 1, heading: 'N', colour: 'amber', step: 1, reason: 'leak-blocked',
    });
    expect(blocked.solved).toBe(true);

    const emitter = run(['....', 'a..A', 'a..a', '....']);
    expect(emitter.ends).toContainEqual({
      row: 2, col: 3, heading: 'E', colour: 'amber', step: 3, reason: 'leak-emitter',
    });
    expect(emitter.ends).toContainEqual({
      row: 2, col: 0, heading: 'W', colour: 'amber', step: 3, reason: 'leak-emitter',
    });
    expect(emitter.solved).toBe(true);
  });

  it('AC-12: the loop guard ends a pulse whose state already occurred, within the state bound', () => {
    // A ring of four cells where each state leads to the next and the last
    // leads back to the first. The real part kit cannot form such a ring from
    // an emitter, so the stepping loop is exercised directly.
    const ring: Pulse[] = [
      { row: 0, col: 0, heading: 'E', colour: 'amber' },
      { row: 0, col: 1, heading: 'S', colour: 'amber' },
      { row: 1, col: 1, heading: 'W', colour: 'amber' },
      { row: 1, col: 0, heading: 'N', colour: 'amber' },
    ];
    const next = (p: Pulse): Pulse => {
      const i = ring.findIndex((q) => q.row === p.row && q.col === p.col);
      return ring[(i + 1) % ring.length] as Pulse;
    };
    const { frames, ends } = propagate(
      [ring[0] as Pulse],
      (p) => ({ kind: 'continue', pulses: [next(p)] }),
      288
    );
    expect(frames).toHaveLength(4);
    expect(ends).toEqual([{ ...ring[0], step: 4, reason: 'loop' }]);
  });

  it('every run over a 4x4 board with up to two parts ends within 288 steps', () => {
    const orientations: Orientation[] = [0, 1, 2, 3];
    const kinds: { part: PartKind; orientation: Orientation }[] = [
      ...orientations.map((orientation) => ({ part: 'bend' as const, orientation })),
      ...orientations.map((orientation) => ({ part: 'splitter' as const, orientation })),
      { part: 'bridge', orientation: 0 },
      { part: 'inverter', orientation: 0 },
    ];
    const rows = ['.a..', 'c...', '..#.', '..a.'];
    const cells: [number, number][] = [
      [0, 0], [0, 2], [0, 3], [1, 1], [1, 2], [1, 3],
      [2, 0], [2, 1], [2, 3], [3, 0], [3, 1], [3, 3],
    ];
    let runs = 0;
    for (let i = 0; i < cells.length; i++) {
      for (let j = i + 1; j < cells.length; j++) {
        for (const a of kinds) {
          for (const b of kinds) {
            const [r1, c1] = cells[i] as [number, number];
            const [r2, c2] = cells[j] as [number, number];
            const trace = run(rows, [
              put(r1, c1, a.part, a.orientation),
              put(r2, c2, b.part, b.orientation),
            ]);
            expect(trace.frames.length).toBeLessThanOrEqual(288);
            runs++;
          }
        }
      }
    }
    expect(runs).toBe(66 * 100);
  });
});

describe('determinism', () => {
  // Cyan is inverted to Amber, split, one branch bent into the target and the
  // other crossing a Bridge where an Amber pulse comes the other way.
  const rows = ['.A..', 'c...', '....', '..a.'];
  const placements = [
    put(1, 1, 'inverter'),
    put(1, 2, 'splitter', 0),
    put(0, 2, 'bend', 0),
    put(2, 2, 'bridge'),
  ];

  it('AC-13: running twice gives identical traces', () => {
    expect(run(rows, placements)).toEqual(run(rows, placements));
  });

  it('AC-13: placement order does not change the trace', () => {
    expect(run(rows, [...placements].reverse())).toEqual(run(rows, placements));
  });

  it('AC-13: golden trace of a Splitter, Bend, Bridge and Inverter board', () => {
    const trace = run(rows, placements);
    expect(trace.solved).toBe(true);
    expect(trace).toMatchSnapshot();
  });

  it('frames are sorted by row, column, heading and colour and are never empty', () => {
    const trace = run(rows, placements);
    for (const frame of trace.frames) {
      expect(frame.length).toBeGreaterThan(0);
      const sorted = [...frame].sort(
        (a, b) =>
          a.row - b.row ||
          a.col - b.col ||
          'NESW'.indexOf(a.heading) - 'NESW'.indexOf(b.heading) ||
          a.colour.localeCompare(b.colour)
      );
      expect(frame).toEqual(sorted);
    }
  });
});

describe('placements that cannot take effect', () => {
  it('ignores a part on a non-Empty cell, off the board, or a second part on one cell', () => {
    const rows = ['...', 'a.A', '...'];
    const trace = run(rows, [
      put(1, 0, 'bend'),
      put(9, 9, 'bend'),
      put(0, 0, 'bridge'),
      put(0, 0, 'bend'),
    ]);
    expect(trace.partsUsed).toBe(1);
    expect(trace.solved).toBe(true);
  });
});
