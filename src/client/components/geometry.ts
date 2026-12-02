import type { Heading } from '../../shared/engine';

/** Every cell is drawn in a 100 x 100 box; the board's SVG scales those boxes to the screen. */
export const CELL = 100;

/** Midpoint of each cell side, where track meets the next cell. */
export const SIDE_POINT: Record<Heading, { x: number; y: number }> = {
  N: { x: 50, y: 0 },
  E: { x: 100, y: 50 },
  S: { x: 50, y: 100 },
  W: { x: 0, y: 50 },
};
