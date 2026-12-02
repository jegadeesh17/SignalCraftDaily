import type { PartKind } from '../../shared/engine';
import { PART_KINDS } from '../../shared/engine';
import { remaining, trayParts } from '../game/board-state';
import type { BoardState } from '../game/board-state';
import type { Feedback, useBoardInput } from '../game/use-board-input';
import { PART_LABEL } from '../game/labels';
import { PartTile } from './art';

/** Defines the diagonal hatch that marks a spent tray slot. Rendered once per screen. */
export function HatchDefs() {
  return (
    <svg width={0} height={0} aria-hidden="true" focusable="false" className="absolute">
      <defs>
        <pattern id="sc-hatch" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={8} className="stroke-ink-soft" strokeWidth={2.5} />
        </pattern>
      </defs>
    </svg>
  );
}

const SLOTS = PART_KINDS.length;

export interface TrayProps {
  state: BoardState;
  input: ReturnType<typeof useBoardInput>;
  readOnly: boolean;
  feedback: Feedback | null;
}

/** The switch rail: four slots, each a bakelite insert with an engraved count. */
export function Tray({ state, input, readOnly, feedback }: TrayProps) {
  const parts = trayParts(state.tray);
  return (
    <div className="tray" role="group" aria-label="Parts tray">
      {Array.from({ length: SLOTS }, (_, i) => {
        const part: PartKind | undefined = parts[i];
        if (!part) return <div key={`blank-${i}`} className="tray-slot tray-slot-blank" aria-hidden="true" />;
        const left = remaining(state, part);
        const selected = state.selected === part;
        const shaking = feedback?.kind === 'shake' && feedback.part === part;
        return (
          <button
            key={part}
            type="button"
            className="tray-slot"
            data-spent={left === 0 || undefined}
            data-selected={selected || undefined}
            aria-pressed={selected}
            aria-keyshortcuts={String(i + 1)}
            aria-label={`${PART_LABEL[part]}, ${left === 0 ? 'none left' : `${left} left`}`}
            disabled={readOnly}
            {...input.trayProps(part)}
          >
            <span key={shaking ? feedback?.n : 0} className="slot-insert" data-shake={shaking || undefined}>
              <PartTile part={part} />
              {left === 0 && (
                <svg viewBox="0 0 100 100" className="slot-hatch" aria-hidden="true" focusable="false">
                  <rect x={4} y={4} width={92} height={92} rx={5} fill="url(#sc-hatch)" />
                </svg>
              )}
            </span>
            <span className="slot-count" aria-hidden="true">
              {left}
            </span>
          </button>
        );
      })}
    </div>
  );
}
