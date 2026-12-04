import { useEffect, useState } from 'react';
import type { SplashResponse } from '../../shared/api';
import type { ClientServices } from '../boot';
import { RANK_LABEL } from '../game/session';
import { parseRowsForDrawing } from './miniParse';
import { LoadError } from './LoadError';
import { PanelArt } from './PanelArt';
import { Pips } from './Plate';
import type { LampState } from './art';

/** The feed card's shape while it loads. */
export function SplashSkeleton() {
  const empty = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => ({ kind: 'empty' as const })));
  return (
    <main className="splash" aria-busy="true" aria-label="Loading today's puzzle">
      <div className="splash-panel">
        <PanelArt className="splash-art skeleton-pulse" cells={empty} />
      </div>
      <div className="splash-info" aria-hidden="true">
        <div className="skeleton-bar skeleton-bar-wide" />
        <div className="skeleton-bar" />
        <div className="skeleton-bar skeleton-bar-short" />
        <div className="run-lever play-lever skeleton-lever" />
      </div>
    </main>
  );
}

function normalizeStreak(streak: number): number {
  return Number.isFinite(streak) && streak > 0 ? Math.trunc(streak) : 0;
}

function SolverLine({ data, loggedIn }: { data: SplashResponse; loggedIn: boolean }) {
  if (loggedIn && data.me) {
    return (
      <p className="splash-result">
        <span className="stamp stamp-small" data-kind={data.me.rank}>
          {RANK_LABEL[data.me.rank]}
        </span>
        <span>
          {data.me.bestParts} {data.me.bestParts === 1 ? 'part' : 'parts'}
        </span>
      </p>
    );
  }
  if (data.solvers === null) return null;
  return (
    <p className="splash-count">{data.solvers === 0 ? 'Be the first to solve' : `${data.solvers} solved`}</p>
  );
}

/** The inline feed card: the day's panel with its lamps dark, and one big PLAY lever. */
export function SplashCard({ data, services }: { data: SplashResponse; services: ClientServices }) {
  const { puzzle } = data;
  // Login state comes strictly from `player`, never from `me` (ADR-0009).
  const loggedIn = data.player !== null;
  const streak = data.player !== null ? normalizeStreak(data.player.streak) : null;
  const cells = parseRowsForDrawing(puzzle.rows);
  const lamps = new Map<string, LampState>();
  if (loggedIn && data.me) {
    cells.forEach((line, row) =>
      line.forEach((cell, col) => {
        if (cell.kind === 'target') lamps.set(`${row}:${col}`, 'lit');
      })
    );
  }
  return (
    <main
      className={loggedIn ? 'splash' : 'splash splash-logged-out'}
      data-auth={loggedIn ? 'signed-in' : 'logged-out'}
    >
      <div className="splash-panel">
        <span className="screw screw-tl" aria-hidden="true" />
        <span className="screw screw-tr" aria-hidden="true" />
        <span className="screw screw-bl" aria-hidden="true" />
        <span className="screw screw-br" aria-hidden="true" />
        <PanelArt
          className="splash-art"
          cells={cells}
          lamps={lamps}
          title={`Today's panel, ${puzzle.rows.length} by ${puzzle.rows.length}, with no parts placed`}
        />
      </div>
      <div className="splash-info">
        <h1 className="splash-title">SignalCraft</h1>
        <p className="splash-line">
          {data.isArchive && <span className="splash-archive">Archive · </span>}
          <span>No.&nbsp;{puzzle.number}</span>
          <span aria-hidden="true"> · </span>
          <span>Par&nbsp;{puzzle.par}</span>
          <Pips difficulty={puzzle.difficulty} />
        </p>
        {streak !== null && services.features.streak && (
          <p className="splash-streak num">Streak {streak}</p>
        )}
        {!loggedIn && (
          <p className="splash-guest">
            {services.features.streak
              ? 'Not logged in — log in to keep your streak.'
              : 'Not logged in — log in to save your result.'}
          </p>
        )}
        <SolverLine data={data} loggedIn={loggedIn} />
        <button type="button" className="run-lever play-lever" onClick={(e) => services.platform.expand(e.nativeEvent)}>
          <svg viewBox="0 0 48 48" className="run-lever-icon" aria-hidden="true" focusable="false">
            <rect x={20} y={6} width={8} height={36} rx={4} className="fill-bakelite-hi stroke-engrave" strokeWidth={1.5} />
            <g className="lever-arm">
              <line x1={24} y1={24} x2={24} y2={8} className="stroke-engrave" strokeWidth={4.5} strokeLinecap="round" />
              <circle cx={24} cy={8} r={5.5} className="fill-engrave" />
            </g>
            <circle cx={24} cy={24} r={4} className="fill-engrave stroke-bakelite" strokeWidth={2} />
          </svg>
          <span className="run-lever-label">Play</span>
        </button>
      </div>
    </main>
  );
}

/** Loads the card's data, then draws it. */
export function SplashApp({ services }: { services: ClientServices }) {
  const [state, setState] = useState<{ data: SplashResponse } | { error: unknown } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    services.api.splash().then(
      (data) => live && setState({ data }),
      (error: unknown) => live && setState({ error })
    );
    return () => {
      live = false;
    };
  }, [services, attempt]);

  if (state === null) return <SplashSkeleton />;
  if ('error' in state) {
    return (
      <LoadError
        error={state.error}
        onRetry={() => {
          setState(null);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  return <SplashCard data={state.data} services={services} />;
}
