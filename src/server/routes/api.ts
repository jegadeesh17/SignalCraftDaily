import { Hono } from 'hono';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { isFlairRequest, isPuzzleRef, isSolveRequest } from '../../shared/api';
import type { ErrorCode, ErrorResponse } from '../../shared/api';
import { ApiError } from '../game/errors';
import type { GameService } from '../game/service';
import type { RequestCtx } from '../platform/context';

export interface ApiDeps {
  service: GameService;
  /** Reads the platform context of the request being handled. */
  readCtx: () => RequestCtx;
}

function errorBody(code: ErrorCode, message: string): ErrorResponse {
  return { error: code, message };
}

/** Maps an `ApiError` to its status and `ErrorResponse`; anything else is a 500 with no detail. */
function handleError(error: Error, c: Context) {
  if (error instanceof ApiError) {
    const body = errorBody(error.code, error.message);
    if (error.issues !== undefined) body.issues = error.issues;
    if (error.text !== undefined) body.text = error.text;
    return c.json(body, error.status as ContentfulStatusCode);
  }
  console.error('unhandled error in /api', error);
  return c.json(errorBody('server-error', 'Something went wrong on our side.'), 500);
}

/** The `/api` routes: validate, read the context, call one service method, return its result. */
export function createApiRoutes(deps: ApiDeps): Hono {
  const { service, readCtx } = deps;
  const api = new Hono();

  api.get('/splash', async (c) => c.json(await service.splash(readCtx())));

  api.get('/game', async (c) => c.json(await service.game(readCtx())));

  api.post('/solve', async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    if (!isSolveRequest(body)) throw new ApiError('bad-request', 400);
    return c.json(await service.solve(readCtx(), body));
  });

  api.post('/tutorial-done', async (c) => {
    await service.tutorialDone(readCtx());
    return c.json({ ok: true });
  });

  api.post('/reveal', async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    if (!isPuzzleRef(body)) throw new ApiError('bad-request', 400);
    return c.json(await service.reveal(readCtx(), body));
  });

  api.post('/share', async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    if (!isPuzzleRef(body)) throw new ApiError('bad-request', 400);
    return c.json(await service.share(readCtx(), body));
  });

  api.post('/flair', async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    if (!isFlairRequest(body)) throw new ApiError('bad-request', 400);
    return c.json(await service.setFlair(readCtx(), body));
  });

  api.onError(handleError);
  return api;
}
