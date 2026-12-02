import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';

const app = new Hono();

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
