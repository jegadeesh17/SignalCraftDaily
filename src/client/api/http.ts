import type { ErrorCode, ErrorResponse } from '../../shared/api';
import type { GameApi } from './gameApi';
import type { ApiFailure } from './gameApi';

/** Every `ErrorCode`; typed as a record so adding a code to the contract fails the build here. */
const ERROR_CODES: Record<ErrorCode, true> = {
  'bad-request': true,
  'logged-out': true,
  'unbound-post': true,
  'wrong-puzzle': true,
  'invalid-placements': true,
  'not-solved': true,
  revealed: true,
  'already-solved': true,
  'already-shared': true,
  'comment-failed': true,
  'server-error': true,
};

const UNAVAILABLE: ApiFailure = { kind: 'unavailable' };

/** Code used for a 4xx the server answered without a readable `ErrorResponse` (for example a route not built yet). */
const FALLBACK_REJECTION: ErrorCode = 'bad-request';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_CODES, value);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return undefined;
  }
}

/** Builds the `rejected` failure from an `ErrorResponse` body, keeping `issues` and `text` as the mock does. */
function rejection(body: unknown): ApiFailure {
  if (!isRecord(body) || !isErrorCode(body.error)) {
    return { kind: 'rejected', code: FALLBACK_REJECTION };
  }
  const failure: Extract<ApiFailure, { kind: 'rejected' }> = { kind: 'rejected', code: body.error };
  if (Array.isArray(body.issues)) failure.issues = body.issues as NonNullable<ErrorResponse['issues']>;
  if (typeof body.text === 'string') failure.text = body.text;
  return failure;
}

/**
 * One same-origin request. 2xx resolves with the parsed JSON object; 4xx rejects with `rejected`;
 * a network error, a 5xx or an unreadable 2xx rejects with `unavailable`. The one 5xx that is a
 * refusal is a failed share comment (502 `comment-failed`), which carries the text for the copy box.
 */
async function request<T>(path: string, init?: { body: unknown }): Promise<T> {
  let response: Response;
  try {
    response =
      init === undefined
        ? await fetch(path, { credentials: 'same-origin' })
        : await fetch(path, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(init.body),
          });
  } catch {
    throw UNAVAILABLE;
  }

  if (response.ok) {
    const body = await readJson(response);
    if (!isRecord(body)) throw UNAVAILABLE;
    return body as T;
  }

  if (response.status >= 400 && response.status < 500) throw rejection(await readJson(response));

  if (response.status >= 500) {
    const body = await readJson(response);
    if (isRecord(body) && body.error === 'comment-failed') throw rejection(body);
  }
  throw UNAVAILABLE;
}

/** The live adapter: same-origin `fetch` to the game server. */
export function createHttpApi(): GameApi {
  return {
    splash: () => request('/api/splash'),
    game: () => request('/api/game'),
    solve: (req) => request('/api/solve', { body: req }),
    tutorialDone: async () => {
      await request('/api/tutorial-done', { body: {} });
    },
    reveal: (req) => request('/api/reveal', { body: req }),
    share: (req) => request('/api/share', { body: req }),
    setFlair: (req) => request('/api/flair', { body: req }),
  };
}
