import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameResponse } from '../../shared/api';
import { rankFor } from '../../shared/engine';
import type { Placement, RunTrace } from '../../shared/engine';
import { TUTORIAL } from '../../shared/tutorial';
import { isApiFailure } from '../api/gameApi';
import type { ClientServices } from '../boot';
import { EndCard } from '../components/EndCard';
import { Plate } from '../components/Plate';
import { HatchDefs } from '../components/Tray';
import { createLocalStore } from '../storage/local';
import { createSoundPlayer } from '../sound/sound';
import { PlayScreen } from './PlayScreen';
import type { SolveVerdict } from './PlayScreen';
import { createSaveQueue } from './save-queue';
import type { SaveStatus } from './save-queue';
import { initialSession } from './session';
import type { Session } from './session';

type Screen = 'tutorial' | 'play' | 'end';

interface Notice {
  tone: 'fault' | 'note';
  text: string;
}

const VERIFY_FAILED = "Couldn't verify, try again";

const TUTORIAL_PUZZLE = { par: TUTORIAL.par, rows: TUTORIAL.rows, tray: TUTORIAL.tray };

export interface GameViewProps {
  services: ClientServices;
  game: GameResponse;
  /** Client clock when the game loaded, so the countdown can run on the server's clock. */
  loadedAt: number;
}

/**
 * One visit to the expanded view: the tutorial, the daily panel and the end
 * card, and the player's state across them. The server stays the source of
 * truth; this holds what the screen needs while saves and reveals come back.
 */
export function GameView({ services, game, loadedAt }: GameViewProps) {
  const { puzzle, player } = game;
  const loggedIn = player !== null;
  const [store] = useState(() => createLocalStore());
  const [muted, setMuted] = useState(() => store.muted());
  const [sound] = useState(() => createSoundPlayer({ initialMuted: store.muted() }));
  const [session, setSession] = useState<Session>(() => initialSession(game));
  const [save, setSave] = useState<SaveStatus>({ kind: 'idle' });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [improving, setImproving] = useState<{ bestParts: number } | null>(null);
  const [screen, setScreen] = useState<Screen>(() => {
    if (initialSession(game).status !== 'new') return 'end';
    const done = player ? player.tutorialDone : store.tutorialDone();
    return done ? 'play' : 'tutorial';
  });
  const [returnTo, setReturnTo] = useState<'play' | 'end'>('play');
  const [playKey, setPlayKey] = useState(0);
  const [seed, setSeed] = useState<readonly Placement[]>(
    () => (initialSession(game).status === 'new' ? store.loadDraft(puzzle.number) : null) ?? []
  );

  const latest = useRef({ session, puzzle });
  useEffect(() => {
    latest.current = { session, puzzle };
  });

  useEffect(() => () => sound.dispose(), [sound]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    sound.setMuted(next);
    store.setMuted(next);
    setMuted(next);
  }, [muted, sound, store]);

  const patch = useCallback((p: Partial<Session>) => setSession((s) => ({ ...s, ...p })), []);

  const onSaveStatus = useCallback((status: SaveStatus) => {
    setSave(status);
    if (status.kind === 'rejected') {
      setNotice({ tone: 'fault', text: VERIFY_FAILED });
    } else if (status.kind === 'saved') {
      const r = status.response;
      setNotice(null);
      setSession((s) => ({
        ...s,
        status: 'solved',
        best: r.best,
        streak: r.streak ?? s.streak,
        streakKnown: true,
        stats: r.stats ?? s.stats,
        flairPrompt: r.flairPrompt ?? s.flairPrompt,
        keptBest: !r.improved,
      }));
    }
  }, []);

  const [queue] = useState(() =>
    createSaveQueue({
      send: (request) => services.api.solve(request),
      store,
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      onChange: onSaveStatus,
    })
  );

  // A save left behind by an earlier visit goes out again, and lands on the end card if it works (AC-53).
  useEffect(() => {
    if (!loggedIn) return;
    const resumed = queue.resume(puzzle.number);
    void resumed?.then((outcome) => {
      if (outcome.kind === 'saved') {
        setNotice(null);
        setScreen('end');
      }
    });
    return () => queue.dispose();
  }, [queue, loggedIn, puzzle.number]);

  const markTutorialDone = useCallback(() => {
    store.markTutorialDone();
    if (loggedIn) {
      services.api.tutorialDone().catch((error: unknown) => {
        console.error('Could not record the finished tutorial', error);
      });
    }
  }, [store, loggedIn, services.api]);

  const solveDaily = useCallback(
    async (trace: RunTrace, placements: Placement[]): Promise<SolveVerdict> => {
      const parts = trace.partsUsed;
      const local = (s: Session): Session => {
        const improved = !s.best || parts < s.best.parts;
        return {
          ...s,
          status: 'solved',
          best: improved ? { parts, rank: rankFor(parts, puzzle.par), placements } : s.best,
          keptBest: !improved,
        };
      };
      if (!loggedIn) {
        setSession(local);
        return 'accept';
      }
      setNotice(null);
      const outcome = await queue.submit({ puzzle: puzzle.number, placements });
      if (outcome.kind === 'saved') return 'accept';
      if (outcome.kind === 'rejected') return 'reject';
      // The save will keep retrying; the end card shows the local result meanwhile.
      setSession((s) => ({ ...local(s), streakKnown: s.status === 'solved' ? s.streakKnown : false }));
      return 'pending';
    },
    [loggedIn, puzzle.number, puzzle.par, queue]
  );

  const finishTutorial = () => {
    markTutorialDone();
    if (returnTo === 'end' || session.status !== 'new') {
      setScreen('end');
    } else {
      setSeed(store.loadDraft(puzzle.number) ?? []);
      setPlayKey((k) => k + 1);
      setScreen('play');
    }
  };

  const startImprove = () => {
    const best = session.best;
    if (!best) return;
    setSeed(best.placements);
    setImproving({ bestParts: best.parts });
    setNotice(null);
    setPlayKey((k) => k + 1);
    setScreen('play');
  };

  const replayTutorial = () => {
    setReturnTo(screen === 'end' ? 'end' : 'play');
    setPlayKey((k) => k + 1);
    setScreen('tutorial');
  };

  const reveal = async () => {
    try {
      const result = await services.api.reveal({ puzzle: puzzle.number });
      store.clearDraft(puzzle.number);
      setNotice(null);
      setImproving(null);
      setSession((s) => ({
        ...s,
        status: 'revealed',
        revealedSolution: result.solution,
        streak: result.streak,
        streakKnown: true,
      }));
      setScreen('end');
    } catch (error) {
      const text =
        isApiFailure(error) && error.kind === 'rejected'
          ? error.code === 'already-solved'
            ? 'You already solved this one.'
            : "Couldn't reveal the solution."
          : "Couldn't reach the server. Try again.";
      setNotice({ tone: 'fault', text });
    }
  };

  const retrySave = () => {
    void queue.retry();
  };

  return (
    <div className="game" data-screen={screen}>
      <HatchDefs />
      <Plate
        number={puzzle.number}
        par={puzzle.par}
        difficulty={puzzle.difficulty}
        heading={screen === 'tutorial' ? 'Practice' : undefined}
        muted={muted}
        onToggleMute={toggleMute}
        onHelp={screen === 'tutorial' || improving ? undefined : replayTutorial}
      />
      {game.isArchive && (
        <p className="archive-strip">
          Archive · No.&nbsp;{puzzle.number}
          {services.features.streak && <span> · your streak is not affected</span>}
        </p>
      )}
      {screen === 'end' ? (
        <EndCard
          services={services}
          puzzle={puzzle}
          isArchive={game.isArchive}
          loggedIn={loggedIn}
          session={session}
          save={save}
          nextPuzzleAt={game.nextPuzzleAt}
          serverNow={game.serverNow}
          loadedAt={loadedAt}
          onImprove={startImprove}
          onRetrySave={retrySave}
          onSession={patch}
        />
      ) : screen === 'tutorial' ? (
        <PlayScreen
          key={`tutorial-${playKey}`}
          mode="tutorial"
          puzzle={TUTORIAL_PUZZLE}
          initialPlacements={[]}
          improving={null}
          canReveal={false}
          revealCostsStreak={false}
          notice={null}
          onEdit={() => undefined}
          onDraft={() => undefined}
          onSolved={() => {
            markTutorialDone();
            return Promise.resolve('accept');
          }}
          onComplete={finishTutorial}
          onSkip={finishTutorial}
          onReveal={() => undefined}
          removeHint={{ shouldShow: () => false, markSeen: () => undefined }}
          sound={sound}
        />
      ) : (
        <PlayScreen
          key={`play-${playKey}`}
          mode="daily"
          puzzle={puzzle}
          initialPlacements={seed}
          improving={improving}
          canReveal={services.features.reveal && loggedIn && session.status === 'new' && !improving}
          revealCostsStreak={!game.isArchive}
          notice={notice}
          onEdit={() => setNotice(null)}
          onDraft={(placements) => {
            if (latest.current.session.status === 'new') store.saveDraft(puzzle.number, placements);
          }}
          onSolved={solveDaily}
          onComplete={() => {
            setImproving(null);
            setScreen('end');
          }}
          onBack={() => {
            setImproving(null);
            setNotice(null);
            setScreen('end');
          }}
          onReveal={() => void reveal()}
          removeHint={{ shouldShow: () => !store.removeHintSeen(), markSeen: () => store.markRemoveHintSeen() }}
          sound={sound}
        />
      )}
    </div>
  );
}
