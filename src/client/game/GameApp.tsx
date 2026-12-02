import { useEffect, useState } from 'react';
import type { GameResponse } from '../../shared/api';
import type { ClientServices } from '../boot';
import { LoadError } from '../components/LoadError';
import { PanelArt } from '../components/PanelArt';
import { GameView } from './GameView';

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; game: GameResponse; loadedAt: number }
  | { kind: 'error'; error: unknown };

/** The panel's shape while the puzzle loads, so nothing jumps when it arrives. */
export function GameSkeleton() {
  const empty = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => ({ kind: 'empty' as const })));
  return (
    <div className="game" aria-busy="true" aria-label="Loading today's panel">
      <header className="plate plate-skeleton" aria-hidden="true" />
      <main className="play" aria-hidden="true">
        <div className="board-frame">
          <div className="board-well">
            <PanelArt className="board-art skeleton-pulse" cells={empty} />
          </div>
        </div>
        <div className="status" />
        <div className="tray">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="tray-slot tray-slot-blank" />
          ))}
        </div>
      </main>
    </div>
  );
}

/** Loads today's panel, then hands it to the game. */
export function GameApp({ services }: { services: ClientServices }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    services.api.game().then(
      (game) => live && setLoad({ kind: 'ready', game, loadedAt: Date.now() }),
      (error: unknown) => live && setLoad({ kind: 'error', error })
    );
    return () => {
      live = false;
    };
  }, [services, attempt]);

  if (load.kind === 'loading') return <GameSkeleton />;
  if (load.kind === 'error') {
    return (
      <LoadError
        error={load.error}
        onRetry={() => {
          setLoad({ kind: 'loading' });
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  return <GameView services={services} game={load.game} loadedAt={load.loadedAt} />;
}
