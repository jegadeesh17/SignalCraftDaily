export interface RunLeverProps {
  /** The lever is thrown while a run plays and stays thrown until the board is edited. */
  thrown: boolean;
  running: boolean;
  /** The tutorial is pointing at it. */
  beckon: boolean;
  onRun: () => void;
}

/** The RUN lever: the largest thumb target on the screen, bottom right. */
export function RunLever({ thrown, running, beckon, onRun }: RunLeverProps) {
  return (
    <button
      type="button"
      className="run-lever"
      data-thrown={thrown || undefined}
      data-beckon={beckon || undefined}
      disabled={running}
      aria-keyshortcuts="R"
      aria-label="Run pulse"
      onClick={onRun}
    >
      <svg viewBox="0 0 48 48" className="run-lever-icon" aria-hidden="true" focusable="false">
        <rect x={20} y={6} width={8} height={36} rx={4} className="fill-bakelite-hi stroke-engrave" strokeWidth={1.5} />
        <g className="lever-arm">
          <line x1={24} y1={24} x2={24} y2={8} className="stroke-engrave" strokeWidth={4.5} strokeLinecap="round" />
          <circle cx={24} cy={8} r={5.5} className="fill-engrave" />
        </g>
        <circle cx={24} cy={24} r={4} className="fill-engrave stroke-bakelite" strokeWidth={2} />
      </svg>
      <span className="run-lever-label" aria-hidden="true">
        Run
      </span>
    </button>
  );
}
