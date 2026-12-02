import type { ReactNode } from 'react';

export type StatusTone = 'idle' | 'ok' | 'fault' | 'note';

export interface StatusLineProps {
  tone: StatusTone;
  children: ReactNode;
  /** A quiet action at the right, for example "Reveal solution". */
  action?: ReactNode;
  /** Announced to screen readers only, because the same words are drawn elsewhere on the panel. */
  hidden?: boolean;
}

/** One engraved line under the board: the goal, a run's result, a hint or a problem. A live region, so every change is announced. */
export function StatusLine({ tone, children, action, hidden = false }: StatusLineProps) {
  return (
    <div className="status" data-tone={tone} data-sr-only={hidden || undefined}>
      <p className="status-text" role="status" aria-live="polite">
        {children}
      </p>
      {action}
    </div>
  );
}
