export type Colour = 'amber' | 'cyan';
export type Heading = 'N' | 'E' | 'S' | 'W';
export type PartKind = 'bend' | 'splitter' | 'bridge' | 'inverter';
export type Orientation = 0 | 1 | 2 | 3;
export type Tray = Partial<Record<PartKind, number>>;
export type Rank = 'under-par' | 'par' | 'solved';

export interface Placement {
  row: number;
  col: number;
  part: PartKind;
  orientation: Orientation;
}

export type Cell =
  | { kind: 'empty' }
  | { kind: 'blocked' }
  | { kind: 'emitter'; colour: Colour; fires: Heading }
  | { kind: 'target'; colour: Colour };

export interface Board {
  size: number;
  cells: readonly (readonly Cell[])[];
}

export interface PlayablePuzzle {
  rows: readonly string[];
  tray: Tray;
  par: number;
}

/** A pulse sitting on a cell, with the heading it will move in next. */
export interface Pulse {
  row: number;
  col: number;
  heading: Heading;
  colour: Colour;
}

export type EndReason =
  | 'leak-edge'
  | 'leak-blocked'
  | 'leak-emitter'
  | 'leak-part'
  | 'absorbed'
  | 'loop';

/**
 * A pulse that stopped. `step` is the step at which it stopped, `heading` and
 * `colour` are those it had on arrival. The position is the cell it entered
 * (the Blocked cell, the Emitter, the part, the target); for `leak-edge` it is
 * the last on-board cell, since there is no cell beyond the edge.
 */
export interface PulseEnd extends Pulse {
  step: number;
  reason: EndReason;
}

export interface TargetResult {
  row: number;
  col: number;
  colour: Colour;
  /** Lit cleanly: a matching pulse arrived and no other-colour pulse did. */
  lit: boolean;
  /** A pulse of the other colour arrived. */
  wrongHit: boolean;
}

export interface ShortAt {
  row: number;
  col: number;
  channel: 'single' | 'horizontal' | 'vertical';
  cause: 'colours' | 'axes';
}

export interface RunTrace {
  /**
   * `frames[k]` is the set of live pulses after step k, sorted by row, column,
   * heading and colour. `frames[0]` is step 0, at the emitters. A frame is
   * never empty: the run ends when the next one would be.
   */
  frames: Pulse[][];
  ends: PulseEnd[];
  targets: TargetResult[];
  shorts: ShortAt[];
  solved: boolean;
  partsUsed: number;
}

export type PlacementIssueCode =
  | 'out-of-bounds'
  | 'not-empty-cell'
  | 'duplicate-cell'
  | 'over-tray'
  | 'bad-orientation'
  | 'unknown-part';

export interface PlacementIssue {
  index: number;
  code: PlacementIssueCode;
}

export type Verdict =
  | { kind: 'invalid'; issues: PlacementIssue[] }
  | { kind: 'unsolved'; trace: RunTrace }
  | { kind: 'solved'; trace: RunTrace; partsUsed: number; rank: Rank };

export const HEADINGS: readonly Heading[] = ['N', 'E', 'S', 'W'];
export const COLOURS: readonly Colour[] = ['amber', 'cyan'];
export const PART_KINDS: readonly PartKind[] = [
  'bend',
  'splitter',
  'bridge',
  'inverter',
];
