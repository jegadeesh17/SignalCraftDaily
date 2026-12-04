import { useState } from 'react';
import type { FlairChoice, FlairPrompt } from '../../shared/api';
import type { ClientServices } from '../boot';

export interface FlairPanelProps {
  services: ClientServices;
  flair: FlairChoice;
  prompt: FlairPrompt | null;
  onChange: (flair: FlairChoice) => void;
}

/** The flair prompt after a first on-day solve (AC-80), then a small switch (AC-112). */
export function FlairPanel({ services, flair, prompt, onChange }: FlairPanelProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const choose = async (on: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      const response = await services.api.setFlair({ on });
      onChange(response.flair);
    } catch {
      setProblem("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (flair === 'unavailable') {
    return <p className="flair-note">Flair unavailable here</p>;
  }

  if (flair === 'unset' && prompt) {
    return (
      <div className="flair-prompt">
        <p className="flair-switch-label">Streak flair</p>
        {prompt.currentFlair !== null && prompt.currentFlair !== '' && (
          <p className="flair-info" role="note">
            This replaces your current flair, “{prompt.currentFlair}”. Turning it off restores it.
          </p>
        )}
        <div className="flair-actions">
          <button type="button" className="btn btn-bakelite" disabled={busy} onClick={() => void choose(true)}>
            Show my streak as flair
          </button>
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void choose(false)}>
            Not now
          </button>
        </div>
        {problem && (
          <p className="flair-warn" role="alert">
            {problem}
          </p>
        )}
      </div>
    );
  }

  if (flair === 'on' || flair === 'off') {
    const on = flair === 'on';
    return (
      <div className="flair-switch-row">
        <span id="flair-switch-label" className="flair-switch-label">
          Streak flair
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="flair-switch-label"
          className="switch"
          disabled={busy}
          onClick={() => void choose(!on)}
        >
          <span className="switch-knob" aria-hidden="true" />
          <span className="switch-word" aria-hidden="true">
            {on ? 'On' : 'Off'}
          </span>
        </button>
        {problem && (
          <p className="flair-warn" role="alert">
            {problem}
          </p>
        )}
      </div>
    );
  }

  return null;
}
