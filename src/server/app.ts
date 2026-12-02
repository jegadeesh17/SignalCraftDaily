import { Hono } from 'hono';
import { createApiRoutes } from './routes/api';
import type { ApiDeps } from './routes/api';
import { createInternalRoutes } from './routes/internal';
import type { InternalDeps } from './routes/internal';

export type AppDeps = ApiDeps & {
  /** The platform-facing `/internal` routes; left out, only `/api` is served. */
  internal?: InternalDeps;
};

/** Builds the Hono app from its dependencies, so tests call `app.request()` with fakes. */
export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.route('/api', createApiRoutes(deps));
  if (deps.internal) app.route('/internal', createInternalRoutes(deps.internal));
  return app;
}
