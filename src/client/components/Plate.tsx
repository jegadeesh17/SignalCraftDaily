import { MuteToggle } from './MuteToggle';

/** Three rivets: how hard today's panel is. */
export function Pips({ difficulty }: { difficulty: 1 | 2 | 3 }) {
  return (
    <span className="pips" role="img" aria-label={`Difficulty ${difficulty} of 3`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className="pip" data-on={i <= difficulty || undefined} />
      ))}
    </span>
  );
}

export interface PlateProps {
  number: number;
  par: number;
  difficulty: 1 | 2 | 3;
  /** Replaces the puzzle number on the plate, for example the practice panel. */
  heading?: string | undefined;
  /** Whether sound effects are muted. */
  muted?: boolean | undefined;
  /** Toggles sound mute in the header plate. */
  onToggleMute?: (() => void) | undefined;
  /** Shown as a help button that replays the tutorial. */
  onHelp?: (() => void) | undefined;
}

/** The engraved plate across the top of the panel. */
export function Plate({ number, par, difficulty, heading, muted, onToggleMute, onHelp }: PlateProps) {
  return (
    <header className="plate">
      <h1 className="plate-title">
        <span>SignalCraft</span>
        <span className="plate-sep" aria-hidden="true">
          ·
        </span>
        {heading ? (
          <span>{heading}</span>
        ) : (
          <>
            <span>No.&nbsp;{number}</span>
            <span className="plate-sep" aria-hidden="true">
              ·
            </span>
            <span>Par&nbsp;{par}</span>
          </>
        )}
      </h1>
      <div className="plate-tools">
        {!heading && <Pips difficulty={difficulty} />}
        {onToggleMute && <MuteToggle muted={Boolean(muted)} onToggle={onToggleMute} />}
        {onHelp && (
          <button type="button" className="plate-help" onClick={onHelp} aria-label="Replay the tutorial">
            ?
          </button>
        )}
      </div>
    </header>
  );
}
