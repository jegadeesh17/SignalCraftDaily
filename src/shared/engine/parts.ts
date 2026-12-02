import type { Heading, Orientation, PartKind } from './types';

export const OPPOSITE: Readonly<Record<Heading, Heading>> = {
  N: 'S',
  E: 'W',
  S: 'N',
  W: 'E',
};

export const STEP: Readonly<Record<Heading, { dr: number; dc: number }>> = {
  N: { dr: -1, dc: 0 },
  E: { dr: 0, dc: 1 },
  S: { dr: 1, dc: 0 },
  W: { dr: 0, dc: -1 },
};

export type Axis = 'horizontal' | 'vertical';

export function axisOf(heading: Heading): Axis {
  return heading === 'E' || heading === 'W' ? 'horizontal' : 'vertical';
}

/** The two cell sides each Bend orientation joins: W-S, N-W, E-N, S-E. */
const BEND_SIDES: readonly (readonly [Heading, Heading])[] = [
  ['W', 'S'],
  ['N', 'W'],
  ['E', 'N'],
  ['S', 'E'],
];

/** The input side of each Splitter orientation: W, N, E, S. */
const SPLITTER_INPUT: readonly Heading[] = ['W', 'N', 'E', 'S'];

/** The two sides of a Bend, for drawing it. */
export function bendSides(orientation: Orientation): readonly [Heading, Heading] {
  return BEND_SIDES[orientation] as readonly [Heading, Heading];
}

/** The input side and the two output sides of a Splitter, for drawing it. */
export function splitterSides(orientation: Orientation): {
  input: Heading;
  outputs: readonly [Heading, Heading];
} {
  const input = SPLITTER_INPUT[orientation] as Heading;
  const outputs: readonly [Heading, Heading] =
    input === 'W' || input === 'E' ? ['N', 'S'] : ['E', 'W'];
  return { input, outputs };
}

/** Exit headings by the heading a pulse travels when it enters the cell. */
type Exits = Partial<Record<Heading, readonly Heading[]>>;

interface PartRow {
  /** Whether the pulse's colour swaps inside the part. */
  invert: boolean;
  /** Exits per orientation. A heading that is missing is rejected. */
  orientations: readonly Exits[];
}

function straight(): Exits {
  return { N: ['N'], E: ['E'], S: ['S'], W: ['W'] };
}

/**
 * The single lookup table for part behaviour: (part, orientation, entry
 * heading) to exit headings. A pulse moving East enters through the West side,
 * so a side `s` is entered by heading OPPOSITE[s] and left by heading `s`.
 */
const PART_TABLE: Readonly<Record<PartKind, PartRow>> = {
  bend: {
    invert: false,
    orientations: BEND_SIDES.map(([a, b]): Exits => ({
      [OPPOSITE[a]]: [b],
      [OPPOSITE[b]]: [a],
    })),
  },
  splitter: {
    invert: false,
    orientations: SPLITTER_INPUT.map((_, i): Exits => {
      const { input, outputs } = splitterSides(i as Orientation);
      return { [OPPOSITE[input]]: outputs };
    }),
  },
  bridge: { invert: false, orientations: [straight()] },
  inverter: { invert: true, orientations: [straight()] },
};

export interface PartEntry {
  exits: readonly Heading[];
  invert: boolean;
}

/** What a part does with a pulse travelling `heading`; null means it rejects it. */
export function enterPart(
  part: PartKind,
  orientation: Orientation,
  heading: Heading
): PartEntry | null {
  const row = PART_TABLE[part];
  const exits = row.orientations[orientation]?.[heading];
  return exits ? { exits, invert: row.invert } : null;
}

export function isPartKind(value: unknown): value is PartKind {
  return (
    value === 'bend' ||
    value === 'splitter' ||
    value === 'bridge' ||
    value === 'inverter'
  );
}

/** Bend and Splitter have four orientations; Bridge and Inverter only 0. */
export function orientationCount(part: PartKind): 1 | 4 {
  return part === 'bend' || part === 'splitter' ? 4 : 1;
}

/** Tap-to-rotate: next orientation clockwise; parts without rotation stay at 0. */
export function nextOrientation(part: PartKind, o: Orientation): Orientation {
  return orientationCount(part) === 4 ? (((o + 1) % 4) as Orientation) : 0;
}
