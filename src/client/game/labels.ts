import { bendSides, splitterSides } from '../../shared/engine';
import type { Colour, Heading, PartKind } from '../../shared/engine';
import { partAt } from './board-state';
import type { BoardState } from './board-state';

export const PART_LABEL: Record<PartKind, string> = {
  bend: 'Bend',
  splitter: 'Splitter',
  bridge: 'Bridge',
  inverter: 'Inverter',
};

export const COLOUR_LABEL: Record<Colour, string> = { amber: 'Amber', cyan: 'Cyan' };

const HEADING_LABEL: Record<Heading, string> = {
  N: 'North',
  E: 'East',
  S: 'South',
  W: 'West',
};

/** What a placed part does, in words, for its cell label. */
export function describePart(part: PartKind, orientation: 0 | 1 | 2 | 3): string {
  switch (part) {
    case 'bend': {
      const [a, b] = bendSides(orientation);
      return `joins ${HEADING_LABEL[a]} and ${HEADING_LABEL[b]}`;
    }
    case 'splitter': {
      const { input, outputs } = splitterSides(orientation);
      return `input ${HEADING_LABEL[input]}, outputs ${HEADING_LABEL[outputs[0]]} and ${HEADING_LABEL[outputs[1]]}`;
    }
    case 'bridge':
      return 'crosses straight through';
    case 'inverter':
      return 'swaps the colour';
  }
}

/** The screen-reader label of one cell (AC-99), for example "Row 3, column 4, Bend, joins West and South". */
export function cellLabel(state: BoardState, row: number, col: number): string {
  const where = `Row ${row + 1}, column ${col + 1}`;
  const cell = state.board.cells[row]?.[col];
  const placed = partAt(state, row, col);
  if (placed) {
    return `${where}, ${PART_LABEL[placed.part]}, ${describePart(placed.part, placed.orientation)}`;
  }
  switch (cell?.kind) {
    case 'blocked':
      return `${where}, blocked`;
    case 'emitter':
      return `${where}, ${COLOUR_LABEL[cell.colour]} emitter, fires ${HEADING_LABEL[cell.fires]}`;
    case 'target':
      return `${where}, ${COLOUR_LABEL[cell.colour]} lamp`;
    default:
      return `${where}, empty`;
  }
}
