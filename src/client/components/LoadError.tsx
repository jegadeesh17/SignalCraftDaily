import { isApiFailure } from '../api/gameApi';

/** What to tell the player when the panel cannot load, and whether trying again can help. */
function describeLoadError(error: unknown): { title: string; body: string; canRetry: boolean } {
  if (isApiFailure(error) && error.kind === 'rejected') {
    return {
      title: 'No puzzle on this post',
      body: "This post isn't linked to a SignalCraft puzzle.",
      canRetry: false,
    };
  }
  if (isApiFailure(error)) {
    return {
      title: "Can't reach the signal box",
      body: 'Check your connection, then try again. Nothing you did is lost.',
      canRetry: true,
    };
  }
  return {
    title: "The panel didn't load",
    body: error instanceof Error ? error.message : String(error),
    canRetry: false,
  };
}

/** The panel that stands in when a screen cannot load. */
export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const info = describeLoadError(error);
  return (
    <div className="game">
      <main className="notice-panel" role="alert">
        <h1 className="notice-title">{info.title}</h1>
        <p className="notice-body">{info.body}</p>
        {info.canRetry && (
          <button type="button" className="btn btn-bakelite" onClick={onRetry}>
            Try again
          </button>
        )}
      </main>
    </div>
  );
}

