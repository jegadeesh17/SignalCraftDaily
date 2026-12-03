import { useEffect, useMemo, useRef, useState } from 'react';
import type { PublicPuzzle } from '../../shared/api';
import { parseBoard, runPulses } from '../../shared/engine';
import type { Rank } from '../../shared/engine';
import { buildShareText } from '../../shared/share';
import type { ClientServices } from '../boot';
import { formatCountdown, msUntil } from '../game/countdown';
import { plural, RANK_LABEL, statsLine } from '../game/session';
import type { Session } from '../game/session';
import type { SaveStatus } from '../game/save-queue';
import { overlayAt } from '../game/trail';
import { FlairPanel } from './FlairPanel';
import { PanelArt } from './PanelArt';
import { SharePanel } from './SharePanel';
import type { LampState } from './art';

/** Ticks once a second and answers how long is left, on the server's clock. */
function useCountdown(nextAt: string, serverNow: string, loadedAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return msUntil(nextAt, serverNow, loadedAt, now);
}

function Stamp({ children, kind }: { children: string; kind: Rank | 'revealed' }) {
  return (
    <span className="stamp" data-kind={kind}>
      {children}
    </span>
  );
}

function SaveNote({ save, onRetry }: { save: SaveStatus; onRetry: () => void }) {
  let text: string | null = null;
  if (save.kind === 'saving') text = 'Saving…';
  else if (save.kind === 'retrying' || save.kind === 'failed') text = 'Not saved yet';
  return (
    <p className="save-note" role="status" aria-live="polite" data-failed={save.kind === 'failed' || undefined}>
      {text}
      {save.kind === 'failed' && (
        <button type="button" className="link-button" onClick={onRetry}>
          Retry
        </button>
      )}
    </p>
  );
}

export interface EndCardProps {
  services: ClientServices;
  puzzle: PublicPuzzle;
  isArchive: boolean;
  loggedIn: boolean;
  session: Session;
  save: SaveStatus;
  nextPuzzleAt: string;
  serverNow: string;
  loadedAt: number;
  onImprove: () => void;
  onRetrySave: () => void;
  onSession: (patch: Partial<Session>) => void;
}

/** The box's daily log: tomorrow first (streak and countdown), then the result, then share. */
export function EndCard({
  services,
  puzzle,
  isArchive,
  loggedIn,
  session,
  save,
  nextPuzzleAt,
  serverNow,
  loadedAt,
  onImprove,
  onRetrySave,
  onSession,
}: EndCardProps) {
  const left = useCountdown(nextPuzzleAt, serverNow, loadedAt);
  const logRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // Screen readers start at the log when it appears.
    logRef.current?.focus({ preventScroll: true });
  }, []);
  const revealed = session.status === 'revealed';
  const best = session.best;
  const placements = useMemo(
    () => (revealed ? (session.revealedSolution ?? []) : (best?.placements ?? [])),
    [revealed, session.revealedSolution, best]
  );

  const recorded = useMemo(() => {
    const board = parseBoard(puzzle.rows);
    const trace = runPulses(board, placements);
    const lamps = new Map<string, LampState>();
    for (const t of trace.targets) lamps.set(`${t.row}:${t.col}`, t.lit ? 'lit' : 'dark');
    const overlay = { ...overlayAt(trace, trace.frames.length - 1), heads: [] };
    return { board, lamps, overlay };
  }, [puzzle.rows, placements]);

  const rank: Rank | null = best?.rank ?? null;
  const parts = best?.parts ?? placements.length;
  const stats = statsLine(session.stats);
  const { features } = services;
  const showStreak = features.streak && loggedIn && !isArchive && !revealed;
  const canShare = features.share && !revealed && best !== null;
  // What sits under the rank when the streak is not the hero. A logged-in player on a server that saves
  // results needs no caption: the save note says when the result is stored.
  const heroCaption = revealed
    ? isArchive
      ? 'Played, not solved.'
      : 'Played, not solved. Streak reset to 0.'
    : isArchive
      ? features.streak
        ? 'Archive puzzles never change your streak.'
        : null
      : loggedIn
        ? null
        : 'Nothing is saved while logged out.';
  const fallbackText = best
    ? buildShareText({
        puzzle: puzzle.number,
        rank: best.rank,
        parts: best.parts,
        par: puzzle.par,
        streak: loggedIn && !isArchive ? session.streak : null,
        placements: best.placements,
      })
    : '';

  return (
    <section ref={logRef} tabIndex={-1} className="log" aria-label="Daily log">
      <div className="log-hero">
        {showStreak && (
          <div className="log-streak" data-pending={!session.streakKnown || undefined}>
            <p className="log-streak-line">
              {session.streakKnown ? (
                <span className="log-streak-num">{session.streak}</span>
              ) : (
                <span className="log-streak-num log-streak-blank" role="img" aria-label="Streak not counted yet" />
              )}
              <span className="log-unit">day streak</span>
            </p>
            {!session.streakKnown && <p className="log-caption">Counts once your result is saved</p>}
          </div>
        )}
        {!showStreak && (
          <div className="log-streak">
            {revealed ? (
              <Stamp kind="revealed">Revealed</Stamp>
            ) : rank ? (
              <Stamp kind={rank}>{RANK_LABEL[rank]}</Stamp>
            ) : null}
            {heroCaption && <p className="log-caption">{heroCaption}</p>}
          </div>
        )}
        {!isArchive && (
          <div className="log-next">
            {left > 0 ? (
              <>
                <p className="log-clock">{formatCountdown(left)}</p>
                <p className="log-caption">until the next puzzle</p>
              </>
            ) : (
              <p className="log-live">New puzzle is live</p>
            )}
          </div>
        )}
      </div>

      <div className="log-result">
        <div className="log-mini">
          <PanelArt
            className="log-mini-art"
            cells={recorded.board.cells}
            placements={placements}
            lamps={recorded.lamps}
            overlay={recorded.overlay}
            title="Your recorded route"
          />
        </div>
        <div className="log-figures">
          {showStreak && rank && <Stamp kind={rank}>{RANK_LABEL[rank]}</Stamp>}
          <p className="log-parts">
            {plural(parts, 'part', 'parts')} · Par&nbsp;{puzzle.par}
          </p>
          {session.keptBest && best && <p className="log-kept">Best stays at {best.parts}</p>}
          {stats && <p className="log-stats">{stats}</p>}
          {isArchive && <p className="log-stats">Archive · No.&nbsp;{puzzle.number}</p>}
        </div>
      </div>

      {!revealed && (
        <div className="log-actions">
          {!loggedIn && (
            <button type="button" className="btn btn-bakelite" onClick={() => services.platform.showLogin()}>
              {features.streak ? 'Log in to keep your streak' : 'Log in to save your result'}
            </button>
          )}
          {canShare && (
            <SharePanel
              services={services}
              puzzle={puzzle.number}
              loggedIn={loggedIn}
              bestParts={parts}
              sharedParts={session.sharedParts}
              fallbackText={fallbackText}
              primary={loggedIn}
              onShared={(p) => onSession({ sharedParts: p })}
            />
          )}
          <button type="button" className="btn btn-quiet" onClick={onImprove}>
            Improve
          </button>
        </div>
      )}

      {features.flair && loggedIn && !isArchive && !revealed && (
        <FlairPanel
          services={services}
          flair={session.flair}
          prompt={session.flairPrompt}
          onChange={(flair) => onSession({ flair, flairPrompt: null })}
        />
      )}
      {loggedIn && <SaveNote save={save} onRetry={onRetrySave} />}
    </section>
  );
}
