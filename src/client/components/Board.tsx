import type { CSSProperties } from 'react';
import type { ShortAt, TargetResult } from '../../shared/engine';
import { cellLabel } from '../game/labels';
import type { BoardState, Cell2 } from '../game/board-state';
import type { useBoardInput } from '../game/use-board-input';
import type { LeakMark, Overlay } from '../game/trail';
import { lampStates } from '../game/lamps';
import { PanelArt } from './PanelArt';
import { PartTile } from './art';

export interface BoardAnnotation {
  /** The cell the hand-drawn ring circles; none when the note stands alone. */
  cell: Cell2 | null;
  /** At most six words, written onto the panel. */
  label: string;
  /** The row the note sits in, so it never covers the ring. */
  labelRow: number;
}

export interface BoardProps {
  state: BoardState;
  input: ReturnType<typeof useBoardInput>;
  readOnly: boolean;
  overlay: Overlay | null;
  targets: readonly TargetResult[] | null;
  shorts: readonly ShortAt[];
  leaks: readonly LeakMark[];
  annotation: BoardAnnotation | null;
  /** The success sweep of a solving run is playing. */
  sweeping: boolean;
  /** Frame label for assistive tech, for example "Panel, 6 by 6". */
  label: string;
}

/** A tray-sized look at a dragged part, following the pointer. */
function DragGhost({ input }: { input: BoardProps['input'] }) {
  const { drag } = input;
  if (!drag) return null;
  return (
    <div
      className="drag-ghost"
      data-valid={drag.valid}
      style={{ left: drag.point.x, top: drag.point.y }}
      aria-hidden="true"
    >
      <PartTile part={drag.part} orientation={drag.orientation} />
    </div>
  );
}

/**
 * The playable panel: the painted art with one transparent button per cell
 * laid over it. Tap, drag, keyboard and right-click all come from
 * `useBoardInput`; this component only draws.
 */
export function Board({
  state,
  input,
  readOnly,
  overlay,
  targets,
  shorts,
  leaks,
  annotation,
  sweeping,
  label,
}: BoardProps) {
  const n = state.board.size;
  const { feedback, focus, moving } = input;
  const nudged = feedback?.kind === 'nudge' ? feedback.cell : undefined;
  return (
    <div className="board-frame" data-sweeping={sweeping || undefined} data-readonly={readOnly || undefined}>
      <span className="screw screw-tl" aria-hidden="true" />
      <span className="screw screw-tr" aria-hidden="true" />
      <span className="screw screw-bl" aria-hidden="true" />
      <span className="screw screw-br" aria-hidden="true" />
      <div className="board-well" style={{ '--n': n } as CSSProperties}>
        <PanelArt
          className="board-art"
          cells={state.board.cells}
          placements={state.placements}
          lamps={lampStates(targets)}
          overlay={overlay}
          shorts={shorts}
          leaks={leaks}
          liftedFrom={input.liftedFrom}
          dropAt={input.dropAt}
          nudge={nudged ? { ...nudged, n: feedback?.n ?? 0 } : null}
        />
        <div className="board-grid" role="group" aria-label={label} {...input.gridProps}>
          {state.board.cells.map((line, row) =>
            line.map((cell, col) => {
              const fixed = cell.kind !== 'empty';
              const shaking = feedback?.kind === 'shake' && feedback.cell?.row === row && feedback.cell.col === col;
              const isMoving = moving?.row === row && moving.col === col;
              return (
                <button
                  key={`${row}:${col}`}
                  type="button"
                  className="cell"
                  data-cell={`${row}:${col}`}
                  data-fixed={fixed || undefined}
                  data-focused={focus.row === row && focus.col === col ? true : undefined}
                  data-moving={isMoving || undefined}
                  aria-label={cellLabel(state, row, col)}
                  aria-disabled={fixed || readOnly || undefined}
                  {...input.cellProps(row, col)}
                >
                  {shaking && <span key={feedback?.n} className="cell-shake" />}
                </button>
              );
            })
          )}
        </div>
        {annotation && <Annotation annotation={annotation} size={n} />}
        <div className="sweep" aria-hidden="true" />
      </div>
      <DragGhost input={input} />
    </div>
  );
}

/** A hand-drawn ring and a short note, inked straight onto the panel (never a dialog). */
function Annotation({ annotation, size }: { annotation: BoardAnnotation; size: number }) {
  const { cell, label, labelRow } = annotation;
  const x = (cell?.col ?? 0) * 100;
  const y = (cell?.row ?? 0) * 100;
  const ring = `M ${x + 12} ${y + 52} C ${x + 8} ${y + 12}, ${x + 82} ${y + 6}, ${x + 90} ${y + 48} C ${x + 96} ${y + 88}, ${x + 22} ${y + 96}, ${x + 10} ${y + 40}`;
  return (
    <>
      {cell && (
        <svg viewBox={`0 0 ${size * 100} ${size * 100}`} className="board-annotation" aria-hidden="true" focusable="false">
          <path d={ring} className="fill-none stroke-ink annotation-ring" strokeWidth={5} strokeLinecap="round" />
        </svg>
      )}
      <p className="board-note" style={{ top: `${(labelRow / size) * 100}%`, height: `${100 / size}%` }}>
        <span>{label}</span>
      </p>
    </>
  );
}
