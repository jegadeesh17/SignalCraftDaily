import { useState } from 'react';
import type { Cell, Colour, Placement } from '../../shared/engine';
import type { LeakMark, Overlay } from '../game/trail';
import type { ShortAt } from '../../shared/engine';
import { BlockedArt, BufferStop, EmitterArt, Lamp, PartArt, PulseShape, SparkArt } from './art';
import { CELL, SIDE_POINT } from './geometry';
import type { LampState } from './art';

const LINE: Record<Colour, string> = { amber: 'stroke-amber', cyan: 'stroke-cyan' };

/** One placed part. It remembers how far it has turned, so a wrap from 3 back to 0 keeps spinning clockwise. */
function PartAt({ placement }: { placement: Placement }) {
  const [turn, setTurn] = useState<{ orientation: number; turns: number }>({
    orientation: placement.orientation,
    turns: placement.orientation,
  });
  if (turn.orientation !== placement.orientation) {
    setTurn({
      orientation: placement.orientation,
      turns: turn.turns + ((placement.orientation - turn.orientation + 4) % 4),
    });
  }
  return <PartArt part={placement.part} turns={turn.turns} />;
}

/** Painted track for the cells a run has crossed, with a shape bead in each cell and the live pulses on top. */
export function TrailLayer({ overlay, cells }: { overlay: Overlay; cells: readonly (readonly Cell[])[] }) {
  const emitterCell = (row: number, col: number) => cells[row]?.[col]?.kind === 'emitter';
  const lines = overlay.segments.map((s) => {
    const edge = SIDE_POINT[s.side];
    // Leave the emitter's lens alone: its stub is painted from the lens rim outwards.
    const from = emitterCell(s.row, s.col)
      ? { x: 50 + (edge.x - 50) * 0.62, y: 50 + (edge.y - 50) * 0.62 }
      : { x: 50, y: 50 };
    return { s, from, edge, key: `${s.row}:${s.col}:${s.side}:${s.colour}` };
  });
  const beads = new Map<string, { row: number; col: number; colour: Colour }>();
  for (const { s } of lines) {
    if (!emitterCell(s.row, s.col)) beads.set(`${s.row}:${s.col}:${s.colour}`, s);
  }
  const at = (row: number, col: number) => `translate(${col * CELL} ${row * CELL})`;
  return (
    <g pointerEvents="none" data-trail>
      {lines
        .filter(({ s }) => !emitterCell(s.row, s.col))
        .map(({ s, from, edge, key }) => (
          <line
            key={`ink-${key}`}
            transform={at(s.row, s.col)}
            x1={from.x}
            y1={from.y}
            x2={edge.x}
            y2={edge.y}
            className="stroke-ink"
            strokeWidth={19}
          />
        ))}
      {lines.map(({ s, from, edge, key }) => (
        <line
          key={`core-${key}`}
          transform={at(s.row, s.col)}
          x1={from.x}
          y1={from.y}
          x2={edge.x}
          y2={edge.y}
          className={LINE[s.colour]}
          strokeWidth={emitterCell(s.row, s.col) ? 6 : 9}
        />
      ))}
      {[...beads.entries()].map(([key, b]) => (
        <g key={`bead-${key}`} transform={at(b.row, b.col)}>
          <PulseShape colour={b.colour} size={0.72} />
        </g>
      ))}
      {overlay.heads.map((h) => (
        <g
          key={`head-${h.row}:${h.col}:${h.heading}:${h.colour}`}
          transform={at(h.row, h.col)}
          data-pulse={h.colour}
        >
          <g className="pulse-head">
            <PulseShape colour={h.colour} size={1.3} />
          </g>
        </g>
      ))}
    </g>
  );
}

export interface PanelArtProps {
  cells: readonly (readonly Cell[])[];
  placements?: readonly Placement[];
  lamps?: ReadonlyMap<string, LampState>;
  overlay?: Overlay | null;
  shorts?: readonly ShortAt[];
  leaks?: readonly LeakMark[];
  /** The cell a dragged part was lifted from, drawn faded. */
  liftedFrom?: { row: number; col: number } | null;
  /** The cell under a drag, outlined by whether a drop there would work. */
  dropAt?: { row: number; col: number; valid: boolean } | null;
  /** A part that does not turn was tapped: it nudges. `n` restarts the animation. */
  nudge?: { row: number; col: number; n: number } | null;
  className?: string;
  title?: string;
}

/**
 * The whole panel as one SVG: cell beds, blocked squares, lamps, bakelite
 * parts, painted trails, spark marks and buffer stops. The playable board lays
 * transparent buttons over it; the feed card and end card show it as is.
 */
export function PanelArt({
  cells,
  placements = [],
  lamps,
  overlay,
  shorts = [],
  leaks = [],
  liftedFrom,
  dropAt,
  nudge,
  className,
  title,
}: PanelArtProps) {
  const size = cells.length;
  const at = (row: number, col: number) => `translate(${col * CELL} ${row * CELL})`;
  return (
    <svg
      viewBox={`0 0 ${size * CELL} ${size * CELL}`}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {cells.map((line, row) =>
        line.map((_cell, col) => (
          <rect
            key={`bed-${row}:${col}`}
            x={col * CELL + 2}
            y={row * CELL + 2}
            width={CELL - 4}
            height={CELL - 4}
            rx={4}
            className="fill-enamel-deep"
          />
        ))
      )}
      {cells.map((line, row) =>
        line.map((cell, col) => {
          if (cell.kind === 'empty') {
            return (
              <circle
                key={`dot-${row}:${col}`}
                cx={col * CELL + 50}
                cy={row * CELL + 50}
                r={2.5}
                className="fill-enamel-joint"
              />
            );
          }
          return (
            <g key={`cell-${row}:${col}`} transform={at(row, col)}>
              {cell.kind === 'blocked' && <BlockedArt />}
              {cell.kind === 'emitter' && <EmitterArt colour={cell.colour} fires={cell.fires} />}
              {cell.kind === 'target' && (
                <Lamp colour={cell.colour} state={lamps?.get(`${row}:${col}`) ?? 'dark'} grow={1.12} />
              )}
            </g>
          );
        })
      )}
      {placements.map((p) => {
        const lifted = liftedFrom?.row === p.row && liftedFrom.col === p.col;
        return (
          <g
            key={`part-${p.row}:${p.col}:${p.part}`}
            transform={at(p.row, p.col)}
            opacity={lifted ? 0.3 : 1}
          >
            <g className="part-pop">
              <g
                key={nudge?.row === p.row && nudge.col === p.col ? nudge.n : 0}
                className={nudge?.row === p.row && nudge.col === p.col ? 'part-nudge' : undefined}
              >
                <PartAt placement={p} />
              </g>
            </g>
          </g>
        );
      })}
      {shorts.map((s) => (
        <g key={`short-${s.row}:${s.col}`} transform={at(s.row, s.col)} data-short>
          <rect x={2} y={2} width={96} height={96} rx={4} className="fill-fault opacity-25" />
          <g className="spark-pop">
            <SparkArt />
          </g>
        </g>
      ))}
      {overlay && <TrailLayer overlay={overlay} cells={cells} />}
      {leaks.map((m) => (
        <g key={`leak-${m.row}:${m.col}:${m.side}`} transform={at(m.row, m.col)} className="leak-fade">
          <BufferStop side={m.side} />
        </g>
      ))}
      {dropAt && (
        <rect
          x={dropAt.col * CELL + 4}
          y={dropAt.row * CELL + 4}
          width={CELL - 8}
          height={CELL - 8}
          rx={5}
          className={dropAt.valid ? 'fill-none stroke-ink' : 'fill-fault/20 stroke-fault'}
          strokeWidth={6}
          strokeDasharray={dropAt.valid ? undefined : '10 8'}
        />
      )}
    </svg>
  );
}
