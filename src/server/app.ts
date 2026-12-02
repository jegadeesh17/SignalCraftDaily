import { Hono } from 'hono';
import { createApiRoutes } from './routes/api';
import type { ApiDeps } from './routes/api';

export type AppDeps = ApiDeps;

/** Builds the Hono app from its dependencies, so tests call `app.request()` with fakes. */
export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.route('/api', createApiRoutes(deps));
  return app;
}
