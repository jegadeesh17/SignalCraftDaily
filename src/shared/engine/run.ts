import { applicablePlacements } from './board';
import { axisOf, enterPart, STEP } from './parts';
import type {
  Board,
  Colour,
  EndReason,
  Heading,
  Orientation,
  PartKind,
  Placement,
  Pulse,
  PulseEnd,
  RunTrace,
  ShortAt,
  TargetResult,
} from './types';
import { COLOURS, HEADINGS } from './types';

/** What happens to one live pulse when it moves one cell. */
export type Advance =
  | { kind: 'edge' }
  | { kind: 'stop'; reason: Exclude<EndReason, 'leak-edge' | 'loop'>; row: number; col: number }
  | { kind: 'continue'; pulses: Pulse[] };

function stateKey(p: Pulse): string {
  return `${p.row}:${p.col}:${p.heading}:${p.colour}`;
}

function compareHeading(a: Heading, b: Heading): number {
  return HEADINGS.indexOf(a) - HEADINGS.indexOf(b);
}

function comparePulses(a: Pulse, b: Pulse): number {
  return (
    a.row - b.row ||
    a.col - b.col ||
    compareHeading(a.heading, b.heading) ||
    COLOURS.indexOf(a.colour) - COLOURS.indexOf(b.colour)
  );
}

/**
 * The stepping loop of spec 2.4, independent of the cell rules: move every live
 * pulse, let `advance` decide what the entered cell does, merge pulses with equal
 * (cell, heading, colour), then end any pulse whose state occurred earlier in the
 * run (the loop guard). Exported for tests; callers use `runPulses`.
 */
export function propagate(
  initial: readonly Pulse[],
  advance: (pulse: Pulse, step: number) => Advance,
  stateLimit: number
): { frames: Pulse[][]; ends: PulseEnd[] } {
  const merged = new Map<string, Pulse>();
  for (const p of initial) merged.set(stateKey(p), p);
  let live = [...merged.values()].sort(comparePulses);
  const seen = new Set(merged.keys());
  const frames: Pulse[][] = live.length > 0 ? [live] : [];
  const ends: PulseEnd[] = [];

  // Every live frame adds at least one unseen state, so the run is bounded by
  // the number of states; the step cap only protects against a faulty `advance`.
  for (let step = 1; live.length > 0 && step <= stateLimit; step++) {
    const next = new Map<string, Pulse>();
    const stopped = new Map<string, PulseEnd>();
    const stop = (end: PulseEnd) => {
      stopped.set(`${stateKey(end)}:${end.reason}`, end);
    };
    for (const pulse of live) {
      const result = advance(pulse, step);
      if (result.kind === 'edge') {
        stop({ ...pulse, step, reason: 'leak-edge' });
      } else if (result.kind === 'stop') {
        stop({
          row: result.row,
          col: result.col,
          heading: pulse.heading,
          colour: pulse.colour,
          step,
          reason: result.reason,
        });
      } else {
        for (const q of result.pulses) next.set(stateKey(q), q);
      }
    }
    const fresh: Pulse[] = [];
    for (const [key, q] of next) {
      if (seen.has(key)) stop({ ...q, step, reason: 'loop' });
      else {
        seen.add(key);
        fresh.push(q);
      }
    }
    ends.push(...stopped.values());
    live = fresh.sort(comparePulses);
    if (live.length > 0) frames.push(live);
  }
  ends.sort(
    (a, b) =>
      a.step - b.step ||
      comparePulses(a, b) ||
      a.reason.localeCompare(b.reason)
  );
  return { frames, ends };
}

function swap(colour: Colour): Colour {
  return colour === 'amber' ? 'cyan' : 'amber';
}

/**
 * Runs the pulses for a board and placements. Placements should already satisfy
 * `checkPlacements`; any that do not (off the board, on a non-Empty cell, a
 * second part on one cell) are ignored, and `partsUsed` counts only those applied.
 */
export function runPulses(board: Board, placements: readonly Placement[]): RunTrace {
  const { size } = board;
  const parts = new Map<number, { part: PartKind; orientation: Orientation }>();
  for (const p of applicablePlacements(board, placements)) {
    parts.set(p.row * size + p.col, { part: p.part, orientation: p.orientation });
  }

  const initial: Pulse[] = [];
  const targetCells: { row: number; col: number; colour: Colour }[] = [];
  board.cells.forEach((line, row) =>
    line.forEach((cell, col) => {
      if (cell.kind === 'emitter') {
        initial.push({ row, col, heading: cell.fires, colour: cell.colour });
      } else if (cell.kind === 'target') {
        targetCells.push({ row, col, colour: cell.colour });
      }
    })
  );

  const hits = new Map<string, { matched: boolean; wrong: boolean }>();
  interface Channel {
    row: number;
    col: number;
    channel: ShortAt['channel'];
    /** Empty and Inverter cells also short when pulses cross on both axes. */
    checksAxes: boolean;
    colours: Set<Colour>;
    axes: Set<'horizontal' | 'vertical'>;
  }
  const channels = new Map<string, Channel>();

  function enterChannel(
    row: number,
    col: number,
    channel: ShortAt['channel'],
    checksAxes: boolean,
    pulse: Pulse
  ) {
    const key = `${row}:${col}:${channel}`;
    let ch = channels.get(key);
    if (!ch) {
      ch = { row, col, channel, checksAxes, colours: new Set(), axes: new Set() };
      channels.set(key, ch);
    }
    ch.colours.add(pulse.colour);
    ch.axes.add(axisOf(pulse.heading));
  }

  const advance = (pulse: Pulse): Advance => {
    const { dr, dc } = STEP[pulse.heading];
    const row = pulse.row + dr;
    const col = pulse.col + dc;
    const cell = board.cells[row]?.[col];
    if (!cell) return { kind: 'edge' };
    switch (cell.kind) {
      case 'blocked':
        return { kind: 'stop', reason: 'leak-blocked', row, col };
      case 'emitter':
        return { kind: 'stop', reason: 'leak-emitter', row, col };
      case 'target': {
        const key = `${row}:${col}`;
        const hit = hits.get(key) ?? { matched: false, wrong: false };
        if (cell.colour === pulse.colour) hit.matched = true;
        else hit.wrong = true;
        hits.set(key, hit);
        return { kind: 'stop', reason: 'absorbed', row, col };
      }
      case 'empty': {
        const placed = parts.get(row * size + col);
        if (!placed) {
          enterChannel(row, col, 'single', true, pulse);
          return {
            kind: 'continue',
            pulses: [{ row, col, heading: pulse.heading, colour: pulse.colour }],
          };
        }
        const entry = enterPart(placed.part, placed.orientation, pulse.heading);
        if (!entry) return { kind: 'stop', reason: 'leak-part', row, col };
        const channel = placed.part === 'bridge' ? axisOf(pulse.heading) : 'single';
        enterChannel(row, col, channel, placed.part === 'inverter', pulse);
        const colour = entry.invert ? swap(pulse.colour) : pulse.colour;
        return {
          kind: 'continue',
          pulses: entry.exits.map((heading) => ({ row, col, heading, colour })),
        };
      }
    }
  };

  const { frames, ends } = propagate(initial, advance, size * size * HEADINGS.length * COLOURS.length + 1);

  const targets: TargetResult[] = targetCells.map(({ row, col, colour }) => {
    const hit = hits.get(`${row}:${col}`);
    return {
      row,
      col,
      colour,
      lit: Boolean(hit?.matched) && !hit?.wrong,
      wrongHit: Boolean(hit?.wrong),
    };
  });

  const shorts: ShortAt[] = [];
  for (const ch of channels.values()) {
    if (ch.colours.size > 1) {
      shorts.push({ row: ch.row, col: ch.col, channel: ch.channel, cause: 'colours' });
    } else if (ch.checksAxes && ch.axes.size > 1) {
      shorts.push({ row: ch.row, col: ch.col, channel: ch.channel, cause: 'axes' });
    }
  }
  const channelOrder = ['single', 'horizontal', 'vertical'];
  shorts.sort(
    (a, b) =>
      a.row - b.row ||
      a.col - b.col ||
      channelOrder.indexOf(a.channel) - channelOrder.indexOf(b.channel)
  );

  return {
    frames,
    ends,
    targets,
    shorts,
    solved: targets.every((t) => t.lit) && shorts.length === 0,
    partsUsed: parts.size,
  };
}
