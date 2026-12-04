import { useState } from 'react';
import { isApiFailure } from '../api/gameApi';
import type { ClientServices } from '../boot';

type ShareState =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'copybox'; text: string; notice: string | null; copied: boolean };

export interface SharePanelProps {
  services: ClientServices;
  puzzle: number;
  loggedIn: boolean;
  /** Parts used in the best solve; Share unlocks again when this changes (AC-85). */
  bestParts: number;
  sharedParts: number | null;
  /** The text for the copy box when posting is not possible. */
  fallbackText: string;
  onShared: (parts: number) => void;
  /** Whether Share is the primary action on this card. */
  primary: boolean;
}

/** Share: posts the spoiler-free comment, or opens a copy box when that is not possible (AC-83, AC-84). */
export function SharePanel({ services, puzzle, loggedIn, bestParts, sharedParts, fallbackText, onShared, primary }: SharePanelProps) {
  const [state, setState] = useState<ShareState>({ kind: 'idle' });
  /** What the server posted, kept in memory so it disappears on improvement or a later visit (AC-118). */
  const [posted, setPosted] = useState<{ text: string; parts: number } | null>(null);
  const shared = loggedIn && sharedParts === bestParts;

  const openCopyBox = (text: string, notice: string | null) =>
    setState({ kind: 'copybox', text, notice, copied: false });

  const share = async (e: React.MouseEvent) => {
    if (!loggedIn) {
      openCopyBox(fallbackText, null);
      return;
    }
    setState({ kind: 'busy' });
    let allowed: boolean;
    try {
      // Reddit only grants the permission prompt inside the tap itself.
      allowed = await services.platform.canCommentAsPlayer(e.nativeEvent);
    } catch {
      allowed = false;
    }
    if (!allowed) {
      openCopyBox(fallbackText, 'Commenting as you is off, so copy the text instead.');
      return;
    }
    try {
      const response = await services.api.share({ puzzle });
      setPosted({ text: response.text, parts: bestParts });
      onShared(bestParts);
      setState({ kind: 'idle' });
    } catch (error) {
      if (isApiFailure(error) && error.kind === 'rejected' && error.code === 'already-shared') {
        onShared(bestParts);
        setState({ kind: 'idle' });
      } else if (isApiFailure(error) && error.kind === 'rejected' && error.text) {
        openCopyBox(error.text, "Couldn't post the comment, so copy the text instead.");
      } else {
        openCopyBox(fallbackText, "Couldn't post the comment, so copy the text instead.");
      }
    }
  };

  const copy = async (text: string) => {
    try {
      await services.platform.copy(text);
      setState((s) => (s.kind === 'copybox' ? { ...s, copied: true, notice: null } : s));
    } catch {
      setState((s) =>
        s.kind === 'copybox' ? { ...s, copied: false, notice: 'Copy was blocked. Select the text and copy it by hand.' } : s
      );
    }
  };

  if (state.kind === 'copybox') {
    return (
      <div className="share-box">
        <label className="share-label" htmlFor="share-text">
          Your result, ready to paste
        </label>
        <textarea
          id="share-text"
          className="share-text"
          readOnly
          rows={3}
          value={state.text}
          onFocus={(e) => e.currentTarget.select()}
        />
        <div className="share-row">
          <button type="button" className="btn btn-bakelite" onClick={() => void copy(state.text)}>
            Copy
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setState({ kind: 'idle' })}>
            Close
          </button>
        </div>
        <p className="share-note" role="status">
          {state.copied ? 'Copied, paste it in the comments' : state.notice}
        </p>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        className={`btn ${primary ? 'btn-bakelite' : 'btn-quiet'}`}
        disabled={state.kind === 'busy' || shared}
        aria-live="polite"
        onClick={(e) => void share(e)}
      >
        {shared ? 'Shared' : state.kind === 'busy' ? 'Sharing…' : 'Share result'}
      </button>
      {shared && posted && posted.parts === bestParts && (
        <div className="share-posted" role="status">
          <p className="share-label">Comment posted on this puzzle</p>
          <p className="share-quote">{posted.text}</p>
        </div>
      )}
    </>
  );
}
