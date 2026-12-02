import type { Colour, Heading, Pulse, RunTrace, TargetResult } from '../../shared/engine';

/** A painted stretch of track: from the cell centre to the middle of one side. */
export interface Segment {
  row: number;
  col: number;
  side: Heading;
  colour: Colour;
}

/** A buffer stop where a pulse ran out of track, on one side of a cell. */
export interface LeakMark {
  row: number;
  col: number;
  side: Heading;
  colour: Colour;
}

const STEP: Record<Heading, { dr: number; dc: number }> = {
  N: { dr: -1, dc: 0 },
  E: { dr: 0, dc: 1 },
  S: { dr: 1, dc: 0 },
  W: { dr: 0, dc: -1 },
};
const OPPOSITE: Record<Heading, Heading> = { N: 'S', E: 'W', S: 'N', W: 'E' };

export interface Overlay {
  /** Every stretch of track a pulse has travelled up to the shown frame. */
  segments: Segment[];
  /** The pulses alive in the shown frame. */
  heads: Pulse[];
}

/**
 * What to draw on the board when frame `upTo` of a run is showing. A pulse
 * painted in a cell has two halves: the one it arrived by (taken from the
 * pulse that stepped into this cell, so a Bend or an Inverter shows both
 * colours and both sides) and the one it leaves by.
 */
export function overlayAt(trace: RunTrace, upTo: number): Overlay {
  const last = Math.min(upTo, trace.frames.length - 1);
  const seen = new Map<string, Segment>();
  const add = (row: number, col: number, side: Heading, colour: Colour) => {
    seen.set(`${row}:${col}:${side}:${colour}`, { row, col, side, colour });
  };
  for (let k = 0; k <= last; k++) {
    const frame = trace.frames[k] ?? [];
    for (const p of frame) {
      add(p.row, p.col, p.heading, p.colour);
      if (k === 0) continue;
      for (const before of trace.frames[k - 1] ?? []) {
        const step = STEP[before.heading];
        if (before.row + step.dr === p.row && before.col + step.dc === p.col) {
          add(p.row, p.col, OPPOSITE[before.heading], before.colour);
        }
      }
    }
  }
  // A pulse that hit the back of a part drew its arrival half before it stopped.
  const finished = last >= trace.frames.length - 1;
  for (const end of trace.ends) {
    if ((finished || end.step <= last) && end.reason === 'leak-part') {
      add(end.row, end.col, OPPOSITE[end.heading], end.colour);
    }
  }
  return { segments: [...seen.values()], heads: trace.frames[last] ?? [] };
}

/** Where pulses ran out of track, for the buffer stops drawn when a run has ended. */
export function leakMarks(trace: RunTrace): LeakMark[] {
  const seen = new Map<string, LeakMark>();
  const add = (mark: LeakMark) => seen.set(`${mark.row}:${mark.col}:${mark.side}`, mark);
  for (const end of trace.ends) {
    const step = STEP[end.heading];
    switch (end.reason) {
      case 'leak-edge':
        add({ row: end.row, col: end.col, side: end.heading, colour: end.colour });
        break;
      case 'leak-blocked':
      case 'leak-emitter':
        add({ row: end.row - step.dr, col: end.col - step.dc, side: end.heading, colour: end.colour });
        break;
      case 'leak-part':
        add({ row: end.row, col: end.col, side: OPPOSITE[end.heading], colour: end.colour });
        break;
      default:
        break;
    }
  }
  return [...seen.values()];
}

/**
 * Lamp results while a run is still playing: a target lights when a pulse of
 * its colour has arrived and shows a wrong hit when the other colour has, so
 * lamps come on in step with the pulses. Once the run is done the caller uses
 * the trace's own `targets`, which also apply the "no wrong colour" rule.
 */
export function lampsSoFar(trace: RunTrace, upTo: number): TargetResult[] {
  return trace.targets.map((target) => {
    let matching = false;
    let wrong = false;
    for (const end of trace.ends) {
      if (end.reason !== 'absorbed' || end.step > upTo) continue;
      if (end.row !== target.row || end.col !== target.col) continue;
      if (end.colour === target.colour) matching = true;
      else wrong = true;
    }
    return { ...target, lit: matching && !wrong, wrongHit: wrong };
  });
}
