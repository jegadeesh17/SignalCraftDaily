import { serve } from '@hono/node-server';
import { createServer, getServerPort, redis } from '@devvit/web/server';
import { LAUNCH_DATE } from '../shared/calendar';
import { createApp } from './app';
import { createGameService } from './game/service';
import { readRequestCtx } from './platform/context';
import { createRedditActions } from './platform/reddit';
import { createResultStore } from './store/results';

const service = createGameService({
  store: createResultStore(redis),
  reddit: createRedditActions(),
  clock: () => new Date(),
  launch: LAUNCH_DATE,
});

const app = createApp({ service, readCtx: readRequestCtx });

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
