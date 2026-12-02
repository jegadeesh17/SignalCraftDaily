import { serve } from '@hono/node-server';
import { createServer, getServerPort, redis } from '@devvit/web/server';
import { LAUNCH_DATE } from '../shared/calendar';
import { createApp } from './app';
import { createDailyPoster } from './daily/poster';
import { createGameService } from './game/service';
import { readRequestCtx } from './platform/context';
import { createRedditActions } from './platform/reddit';
import { createResultStore } from './store/results';

const store = createResultStore(redis);
const reddit = createRedditActions();
const clock = () => new Date();

const service = createGameService({ store, reddit, clock, launch: LAUNCH_DATE });
const poster = createDailyPoster({ redis, store, reddit, clock, launch: LAUNCH_DATE });

const app = createApp({
  service,
  readCtx: readRequestCtx,
  internal: { poster, clock, launch: LAUNCH_DATE, readCtx: readRequestCtx },
});

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
