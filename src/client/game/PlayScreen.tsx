import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { runPulses } from '../../shared/engine';
import type { Placement, RunTrace, Tray as TrayCounts } from '../../shared/engine';
import { TUTORIAL_SOLUTION } from '../../shared/tutorial';
import { Board } from '../components/Board';
import type { BoardAnnotation } from '../components/Board';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { RunLever } from '../components/RunLever';
import { StatusLine } from '../components/StatusLine';
import type { StatusTone } from '../components/StatusLine';
import { Tray } from '../components/Tray';
import { createBoardState, editsLayout, partAt, reduce } from './board-state';
import type { BoardCommand } from './board-state';
import { summarize } from './status';
import { lampsSoFar, leakMarks, overlayAt } from './trail';
import { useBoardInput } from './use-board-input';
import { usePrefersReducedMotion } from './use-reduced-motion';
import { useRunPlayer } from './use-run-player';
import type { SoundPlayer } from '../sound/sound';

export interface PlayPuzzle {
  par: number;
  rows: readonly string[];
  tray: TrayCounts;
}

export type SolveVerdict = 'accept' | 'reject' | 'pending';

export interface PlayScreenProps {
  mode: 'tutorial' | 'daily';
  puzzle: PlayPuzzle;
  initialPlacements: readonly Placement[];
  /** Set while the player is trying to beat their best. */
  improving: { bestParts: number } | null;
  canReveal: boolean;
  /** Whether revealing costs a streak, for the confirmation text. */
  revealCostsStreak: boolean;
  /** A problem or note from the screen above (a refused save, a failed reveal). */
  notice: { tone: 'fault' | 'note'; text: string } | null;
  /** The board changed, so any notice about the last run is stale. */
  onEdit: () => void;
  onDraft: (placements: readonly Placement[]) => void;
  /** A run solved the puzzle. Resolves when the save has settled (or is still pending). */
  onSolved: (trace: RunTrace, placements: Placement[]) => Promise<SolveVerdict>;
  /**
   * The screen should move on. In a daily puzzle this follows the success sweep
   * by itself; in the tutorial it follows the player's tap on the hand-off.
   */
  onComplete: () => void;
  onSkip?: () => void;
  onBack?: () => void;
  onReveal: () => void;
  /** The one-time "how to remove a part" hint (AC-28). */
  removeHint: { shouldShow: () => boolean; markSeen: () => void };
  sound?: SoundPlayer | undefined;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Longest the end card waits for the first save attempt (AC-46 allows 1.5 s). */
const SAVE_WAIT_CAP_MS = 1400;
const HINT_VISIBLE_MS = 7000;

const prefersPointer = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;

/** Build, run and (in the tutorial) learn: the board, its status line, the tray and the RUN lever. */
export function PlayScreen(props: PlayScreenProps) {
  const { mode, puzzle, improving } = props;
  const tutorial = mode === 'tutorial';
  const reduced = usePrefersReducedMotion();

  const [board, dispatch] = useReducer(
    reduce,
    undefined,
    () => createBoardState(puzzle.rows, puzzle.tray, props.initialPlacements)
  );
  const [runs, setRuns] = useState(0);
  const [solving, setSolving] = useState(false);
  const [confirm, setConfirm] = useState<'clear' | 'reveal' | null>(null);
  const [hintVisible, setHintVisible] = useState(false);
  /** The tutorial is solved and the hand-off to today's puzzle is showing. */
  const [handoff, setHandoff] = useState(false);
  const handoffButton = useRef<HTMLButtonElement>(null);

  const latest = useRef({ board, props });
  useEffect(() => {
    latest.current = { board, props };
  });
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const settleSolve = useCallback(
    async (trace: RunTrace) => {
      const { board: current, props: p } = latest.current;
      setSolving(true);
      const sweepMs = reduced ? 400 : tutorial ? 1100 : 850;
      const placements = [...current.placements];
      const [, verdict] = await Promise.all([
        wait(sweepMs),
        Promise.race([
          p.onSolved(trace, placements),
          wait(SAVE_WAIT_CAP_MS).then((): SolveVerdict => 'pending'),
        ]),
      ]);
      if (!mounted.current) return;
      if (verdict === 'reject') {
        setSolving(false);
        return;
      }
      if (p.mode === 'tutorial') {
        setHandoff(true);
        return;
      }
      p.onComplete();
    },
    [reduced, tutorial]
  );

  const run = useRunPlayer((trace) => {
    if (trace.solved) {
      latest.current.props.sound?.play('solve');
      void settleSolve(trace);
    }
  });
  const running = run.state.phase === 'running';
  const trace = run.state.trace;
  const done = run.state.phase === 'done' && trace !== null;

  const apply = useCallback(
    (command: BoardCommand) => {
      const { board: current, props: p } = latest.current;
      if (editsLayout(command)) {
        run.reset();
        p.onEdit();
      }
      if (command.type === 'place' || command.type === 'move') {
        p.sound?.play('place');
      } else if (command.type === 'rotate') {
        p.sound?.play('rotate');
      } else if (command.type === 'remove' || (command.type === 'clear' && current.placements.length > 0)) {
        p.sound?.play('remove');
      }
      if (
        command.type === 'place' &&
        p.mode === 'daily' &&
        current.placements.length === 0 &&
        p.removeHint.shouldShow()
      ) {
        p.removeHint.markSeen();
        setHintVisible(true);
      }
      dispatch(command);
    },
    // `run` changes identity every render but its methods are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const startRun = useCallback(() => {
    const { board: current, props: p } = latest.current;
    if (run.state.phase === 'running') return;
    const result = runPulses(current.board, current.placements);
    setHintVisible(false);
    setRuns((n) => n + 1);
    p.sound?.play('run');
    run.start(result, reduced);
  }, [reduced, run]);

  const input = useBoardInput({
    state: board,
    readOnly: solving || confirm !== null,
    running,
    apply,
    skipRun: run.skip,
    run: startRun,
  });

  useEffect(() => {
    if (!tutorial && !improving) props.onDraft(board.placements);
    // Only the placements matter for the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.placements]);

  useEffect(() => {
    if (handoff) handoffButton.current?.focus();
  }, [handoff]);

  useEffect(() => {
    if (!hintVisible) return;
    const id = window.setTimeout(() => setHintVisible(false), HINT_VISIBLE_MS);
    return () => window.clearTimeout(id);
  }, [hintVisible]);

  const overlay = useMemo(() => {
    if (!trace) return null;
    const frame = overlayAt(trace, run.state.frame);
    // Once a run is over the pulses have stopped: only the painted track stays.
    return run.state.phase === 'done' ? { ...frame, heads: [] } : frame;
  }, [trace, run.state.frame, run.state.phase]);
  const targets = useMemo(() => {
    if (!trace) return null;
    return done ? trace.targets : lampsSoFar(trace, run.state.frame);
  }, [trace, done, run.state.frame]);
  const summary = done && trace ? summarize(trace) : null;
  const leaks = useMemo(() => (done && trace ? leakMarks(trace) : []), [done, trace]);

  // The tutorial draws its next step onto the panel, derived from the board.
  const annotation: BoardAnnotation | null = useMemo(() => {
    if (!tutorial || solving) return null;
    const target = TUTORIAL_SOLUTION[0];
    if (!target) return null;
    const bend = partAt(board, target.row, target.col);
    if (!bend) return { cell: { row: target.row, col: target.col }, label: 'Tap to place', labelRow: 2 };
    if (bend.orientation !== target.orientation) {
      return { cell: { row: target.row, col: target.col }, label: 'Tap again to rotate', labelRow: 2 };
    }
    return { cell: null, label: 'Run it', labelRow: 2 };
  }, [tutorial, solving, board]);
  const beckon = tutorial && annotation?.label === 'Run it' && !running && !solving;

  let tone: StatusTone = 'idle';
  let text: string;
  let hidden = false;
  if (input.moving) {
    tone = 'note';
    text = `Moving the part · arrows choose a cell · Enter drops it · Esc cancels`;
  } else if (props.notice) {
    tone = props.notice.tone === 'fault' ? 'fault' : 'note';
    text = props.notice.text;
  } else if (summary) {
    tone = summary.solved ? 'ok' : 'note';
    text = summary.text;
  } else if (running) {
    text = 'Running…';
  } else if (tutorial && annotation) {
    text = annotation.label;
    hidden = true; // drawn on the panel itself; the status line only voices it
  } else if (hintVisible) {
    tone = 'note';
    text = prefersPointer() ? 'Right-click or drag off to remove' : 'Hold or drag off to remove';
  } else if (improving) {
    text = `Beat ${improving.bestParts} ${improving.bestParts === 1 ? 'part' : 'parts'} to improve your best.`;
  } else {
    text = 'Light every lamp in its own colour.';
  }

  const revealAction =
    props.canReveal && runs > 0 && !solving && !tutorial ? (
      <button type="button" className="link-button" onClick={() => setConfirm('reveal')}>
        Reveal solution
      </button>
    ) : improving && props.onBack ? (
      <button type="button" className="link-button" onClick={props.onBack}>
        Back to result
      </button>
    ) : null;

  const size = board.board.size;
  return (
    <main className="play" data-mode={mode}>
      <Board
        state={board}
        input={input}
        readOnly={solving || confirm !== null}
        overlay={overlay}
        targets={targets}
        shorts={done && trace ? trace.shorts : []}
        leaks={leaks}
        annotation={annotation}
        sweeping={solving && !!trace?.solved}
        label={`${tutorial ? 'Practice panel' : 'Panel'}, ${size} by ${size}`}
      />
      <StatusLine tone={tone} hidden={hidden} action={revealAction}>
        {text}
      </StatusLine>
      {handoff ? (
        <section className="handoff" aria-labelledby="handoff-title" aria-describedby="handoff-note">
          <h2 id="handoff-title" className="handoff-title">
            You did it
          </h2>
          <p id="handoff-note" className="handoff-note">
            Place, turn, run. Now the real one.
          </p>
          <button ref={handoffButton} type="button" className="btn btn-bakelite handoff-go" onClick={props.onComplete}>
            Play today’s puzzle
          </button>
        </section>
      ) : (
        <>
          <Tray state={board} input={input} readOnly={solving || confirm !== null} feedback={input.feedback} />
          <div className="play-actions">
            {tutorial ? (
              <button type="button" className="btn btn-quiet" onClick={props.onSkip}>
                Skip tutorial
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-quiet"
                disabled={board.placements.length === 0 || running || solving}
                onClick={() => setConfirm('clear')}
              >
                Clear
              </button>
            )}
            <RunLever thrown={running || done} running={running || solving} beckon={beckon} onRun={startRun} />
          </div>
        </>
      )}
      {confirm === 'clear' && (
        <ConfirmDialog
          title="Clear the panel?"
          confirmLabel="Clear all"
          cancelLabel="Keep parts"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            apply({ type: 'clear' });
          }}
        >
          Every part goes back to the tray.
        </ConfirmDialog>
      )}
      {confirm === 'reveal' && (
        <ConfirmDialog
          title="Reveal the solution?"
          confirmLabel="Reveal solution"
          cancelLabel="Keep trying"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            props.onReveal();
          }}
        >
          {props.revealCostsStreak
            ? 'Your streak resets to 0, and this puzzle counts as played, not solved.'
            : 'This puzzle counts as played, not solved. Your streak is not affected.'}
        </ConfirmDialog>
      )}
    </main>
  );
}
