import type { Colour, Heading, Orientation, PartKind } from '../../shared/engine';
import { SIDE_POINT } from './geometry';

/**
 * Panel artwork, drawn in a 100 x 100 cell. Every function returns SVG
 * elements for one cell so the full board, the feed-card miniature and the
 * end-card miniature share one set of drawings. Colours come from the theme
 * classes; amber is always a circle and cyan always a square.
 */

const LENS_FILL: Record<Colour, string> = { amber: 'fill-amber', cyan: 'fill-cyan' };
const LENS_STROKE: Record<Colour, string> = { amber: 'stroke-amber', cyan: 'stroke-cyan' };

/** The lamp shape for a colour: a circle for Amber, a rounded square for Cyan. */
function LensPath({ colour, grow = 1, className }: { colour: Colour; grow?: number; className: string }) {
  if (colour === 'amber') {
    return <circle cx={50} cy={50} r={22 * grow} className={className} />;
  }
  const half = 20 * grow;
  return <rect x={50 - half} y={50 - half} width={half * 2} height={half * 2} rx={6} className={className} />;
}

const RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

export type LampState = 'dark' | 'lit' | 'wrong';

/** A signal lamp: the lens in its own colour and shape, in an ink bezel. */
export function Lamp({ colour, state, grow = 1 }: { colour: Colour; state: LampState; grow?: number }) {
  const lit = state === 'lit';
  return (
    <g data-lamp={state}>
      {lit &&
        RAY_ANGLES.map((deg) => (
          <line
            key={deg}
            x1={50}
            y1={50 - 34 * grow}
            x2={50}
            y2={50 - 42 * grow}
            transform={`rotate(${deg} 50 50)`}
            className="stroke-ink"
            strokeWidth={4.5}
            strokeLinecap="round"
          />
        ))}
      <LensPath
        colour={colour}
        grow={grow}
        className={`${lit ? LENS_FILL[colour] : 'fill-ink-soft'} stroke-ink`}
      />
      <LensPath colour={colour} grow={grow} className="fill-none stroke-ink" />
      {!lit && (
        <LensPath
          colour={colour}
          grow={grow * 0.55}
          className={`fill-none ${LENS_STROKE[colour]}`}
        />
      )}
      {lit && (
        <path
          d="M36 40 Q40 34 47 33"
          className="fill-none stroke-engrave"
          strokeWidth={4}
          strokeLinecap="round"
          opacity={0.7}
          transform={colour === 'amber' ? undefined : 'translate(-1 0)'}
        />
      )}
      {state === 'wrong' && (
        <g strokeLinecap="round">
          <path d="M33 33 L67 67 M67 33 L33 67" className="stroke-engrave" strokeWidth={15} />
          <path d="M33 33 L67 67 M67 33 L33 67" className="stroke-fault" strokeWidth={8} />
        </g>
      )}
    </g>
  );
}

/** An emitter: a lamp that is always on, with an ink stub of track running the way it fires. */
export function EmitterArt({ colour, fires }: { colour: Colour; fires: Heading }) {
  const edge = SIDE_POINT[fires];
  return (
    <g>
      <line x1={50} y1={50} x2={edge.x} y2={edge.y} className="stroke-ink" strokeWidth={13} />
      <Lamp colour={colour} state="lit" />
    </g>
  );
}

/** A blocked cell: a painted-over square with four rivets. */
export function BlockedArt() {
  return (
    <g>
      <rect x={6} y={6} width={88} height={88} rx={3} className="fill-ink" />
      {[
        [16, 16],
        [84, 16],
        [16, 84],
        [84, 84],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={3} className="fill-ink-soft" />
      ))}
      <path d="M30 30 L70 70 M70 30 L30 70" className="stroke-ink-soft" strokeWidth={4} />
    </g>
  );
}

/** A spark: crossed wires. */
export function SparkArt() {
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <path
        d="M58 12 L30 54 L48 54 L40 88 L72 42 L53 42 Z"
        className="fill-fault stroke-engrave"
        strokeWidth={5}
      />
    </g>
  );
}

/** A buffer stop: where a pulse ran out of track, on one side of a cell. */
export function BufferStop({ side }: { side: Heading }) {
  const rotation = { S: 0, W: 90, N: 180, E: 270 }[side];
  return (
    <g transform={`rotate(${rotation} 50 50)`} strokeLinecap="round" data-leak={side}>
      <path d="M50 100 L50 80 M30 80 L70 80" className="stroke-engrave" strokeWidth={13} />
      <path d="M50 100 L50 80 M30 80 L70 80" className="stroke-ink" strokeWidth={7} />
    </g>
  );
}

/** The shape marking a pulse: a circle for Amber, a square for Cyan, in an ink outline. */
export function PulseShape({ colour, size = 1 }: { colour: Colour; size?: number }) {
  if (colour === 'amber') {
    return <circle cx={50} cy={50} r={13 * size} className="fill-amber stroke-ink" strokeWidth={5} />;
  }
  const half = 12 * size;
  return (
    <rect
      x={50 - half}
      y={50 - half}
      width={half * 2}
      height={half * 2}
      rx={3}
      className="fill-cyan stroke-ink"
      strokeWidth={5}
    />
  );
}

/** The engraved face of a part, drawn for orientation 0 and turned from there. */
function Glyph({ part }: { part: PartKind }) {
  const arm = 'fill-none stroke-engrave';
  switch (part) {
    case 'bend':
      return <path d="M4 50 Q50 50 50 96" className={arm} strokeWidth={12} />;
    case 'splitter':
      return (
        <g>
          <path d="M4 50 L50 50 M50 4 L50 96" className={arm} strokeWidth={12} />
          <path d="M17 38 L35 50 L17 62 Z" className="fill-engrave stroke-bakelite" strokeWidth={3} strokeLinejoin="round" />
        </g>
      );
    case 'bridge':
      return (
        <g>
          <path d="M50 4 L50 96" className={arm} strokeWidth={12} />
          <path d="M4 50 L31 50 M69 50 L96 50" className={arm} strokeWidth={12} />
          <path d="M31 50 A19 19 0 0 1 69 50" className="fill-none stroke-bakelite" strokeWidth={21} />
          <path d="M31 50 A19 19 0 0 1 69 50" className={arm} strokeWidth={12} />
        </g>
      );
    case 'inverter':
      return (
        <g>
          <path d="M4 50 L96 50 M50 4 L50 96" className={arm} strokeWidth={6} />
          <circle cx={50} cy={50} r={22} className="fill-bakelite stroke-engrave" strokeWidth={5} />
          <path
            d="M38 44 H60 M55 38 L61 44 L55 50 M62 57 H40 M45 51 L39 57 L45 63"
            className="fill-none stroke-engrave"
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
  }
}

/**
 * A bakelite switch insert with its engraved glyph. `turns` is the clockwise
 * quarter-turns to draw; the board passes a running count so a part keeps
 * turning the same way when it wraps from orientation 3 back to 0.
 */
export function PartArt({ part, turns }: { part: PartKind; turns: number }) {
  const turning = part === 'bend' || part === 'splitter';
  return (
    <g>
      <rect x={4} y={4} width={92} height={92} rx={5} className="fill-bakelite" />
      <rect x={9} y={9} width={82} height={82} rx={3} className="fill-none stroke-bakelite-hi" strokeWidth={2} />
      <g
        data-part={part}
        data-turns={turning ? turns : 0}
        style={{
          transformBox: 'fill-box',
          transformOrigin: 'center',
          transform: `rotate(${turning ? turns * 90 : 0}deg)`,
        }}
        className="part-glyph"
      >
        <rect x={0} y={0} width={100} height={100} fill="none" />
        <Glyph part={part} />
      </g>
    </g>
  );
}

/** A whole-cell SVG wrapper for a part, for tray slots and the drag ghost. */
export function PartTile({ part, orientation = 0 }: { part: PartKind; orientation?: Orientation }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="block h-full w-full">
      <PartArt part={part} turns={orientation} />
    </svg>
  );
}

/** A screw head, for the corners of plates and frames. */
export function ScrewHead({ x, y, r = 4, slot = 0 }: { x: number; y: number; r?: number; slot?: number }) {
  return (
    <g transform={`rotate(${slot} ${x} ${y})`}>
      <circle cx={x} cy={y} r={r} className="fill-enamel-deep stroke-ink-soft" strokeWidth={1} />
      <line x1={x - r * 0.6} y1={y} x2={x + r * 0.6} y2={y} className="stroke-ink-soft" strokeWidth={1.2} />
    </g>
  );
}
