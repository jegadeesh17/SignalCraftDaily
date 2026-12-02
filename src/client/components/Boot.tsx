import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { boot } from '../boot';
import type { ClientServices } from '../boot';
import { LoadError } from './LoadError';

/** Picks the API and platform adapters for this build, then renders the screen. */
export function Boot({ children, skeleton }: { children: (services: ClientServices) => ReactNode; skeleton: ReactNode }) {
  const [state, setState] = useState<{ services: ClientServices } | { error: unknown } | null>(null);
  useEffect(() => {
    boot().then(
      (services) => setState({ services }),
      (error: unknown) => setState({ error })
    );
  }, []);
  if (state === null) return <>{skeleton}</>;
  if ('error' in state) return <LoadError error={state.error} onRetry={() => window.location.reload()} />;
  return <>{children(state.services)}</>;
}
