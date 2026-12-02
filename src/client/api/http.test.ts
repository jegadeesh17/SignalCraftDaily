import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, SolveRequest } from '../../shared/api';
import type { PlacementIssue } from '../../shared/engine';
import { isApiFailure } from './gameApi';
import type { ApiFailure } from './gameApi';
import { createHttpApi } from './http';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const errorBody = (error: ErrorResponse['error'], extra: Partial<ErrorResponse> = {}): ErrorResponse => ({
  error,
  message: 'Refused.',
  ...extra,
});

function stubFetch(...responses: Array<Response | Error>) {
  const queue = [...responses];
  const fn = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => {
    const next = queue.shift();
    if (next === undefined) throw new Error('Unexpected extra fetch call');
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

async function failureOf(call: Promise<unknown>): Promise<ApiFailure> {
  try {
    await call;
  } catch (error) {
    if (isApiFailure(error)) return error;
    throw error;
  }
  throw new Error('Expected the call to be rejected');
}

const solveReq: SolveRequest = {
  puzzle: 3,
  placements: [{ row: 0, col: 1, part: 'bend', orientation: 0 }],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('successful calls', () => {
  it('splash GETs /api/splash and returns the parsed body', async () => {
    const body = { puzzle: { number: 3 }, isArchive: false, solvers: null, player: null, me: null };
    const fetchFn = stubFetch(json(body));
    await expect(createHttpApi().splash()).resolves.toEqual(body);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('/api/splash');
    expect(init?.method ?? 'GET').toBe('GET');
  });

  it('game GETs /api/game and returns the parsed body', async () => {
    const body = { puzzle: { number: 3 }, player: null, stats: null };
    const fetchFn = stubFetch(json(body));
    await expect(createHttpApi().game()).resolves.toEqual(body);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/game');
  });

  it('solve POSTs the request as JSON to /api/solve', async () => {
    const reply = { improved: true, best: { parts: 1 }, streak: 1, stats: null, flairPrompt: null };
    const fetchFn = stubFetch(json(reply));
    await expect(createHttpApi().solve(solveReq)).resolves.toEqual(reply);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('/api/solve');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(init?.body as string)).toEqual(solveReq);
  });

  it('tutorialDone POSTs an empty object and resolves with nothing', async () => {
    const fetchFn = stubFetch(json({ ok: true }));
    await expect(createHttpApi().tutorialDone()).resolves.toBeUndefined();
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('/api/tutorial-done');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({});
  });

  it('reveal, share and setFlair POST to their own paths', async () => {
    const fetchFn = stubFetch(
      json({ solution: [], streak: 0 }),
      json({ status: 'posted', commentId: 'c1', text: 'hi' }),
      json({ flair: 'on' }),
    );
    const api = createHttpApi();
    await api.reveal({ puzzle: 3 });
    await api.share({ puzzle: 3 });
    await expect(api.setFlair({ on: true })).resolves.toEqual({ flair: 'on' });
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual(['/api/reveal', '/api/share', '/api/flair']);
    expect(JSON.parse(fetchFn.mock.calls[0]?.[1]?.body as string)).toEqual({ puzzle: 3 });
    expect(JSON.parse(fetchFn.mock.calls[2]?.[1]?.body as string)).toEqual({ on: true });
  });
});

describe('same-origin requests (AC-102)', () => {
  it('only ever fetches relative /api/ paths', async () => {
    const fetchFn = stubFetch(
      json({}),
      json({}),
      json({}),
      json({ ok: true }),
      json({}),
      json({}),
      json({}),
    );
    const api = createHttpApi();
    await api.splash();
    await api.game();
    await api.solve(solveReq);
    await api.tutorialDone();
    await api.reveal({ puzzle: 3 });
    await api.share({ puzzle: 3 });
    await api.setFlair({ on: false });
    expect(fetchFn).toHaveBeenCalledTimes(7);
    for (const [url] of fetchFn.mock.calls) {
      expect(typeof url).toBe('string');
      expect(url as string).toMatch(/^\/api\//);
      expect(url as string).not.toMatch(/^\/\//);
    }
  });
});

describe('4xx responses reject as rejected', () => {
  it('maps a 422 not-solved to { kind: rejected, code: not-solved } (AC-51)', async () => {
    stubFetch(json(errorBody('not-solved'), 422));
    expect(await failureOf(createHttpApi().solve(solveReq))).toEqual({ kind: 'rejected', code: 'not-solved' });
  });

  it('keeps the issues of a 422 invalid-placements on the failure', async () => {
    const issues: PlacementIssue[] = [{ index: 0, code: 'out-of-bounds' }];
    stubFetch(json({ ...errorBody('invalid-placements'), issues }, 422));
    expect(await failureOf(createHttpApi().solve(solveReq))).toEqual({
      kind: 'rejected',
      code: 'invalid-placements',
      issues,
    });
  });

  it('maps a 400 wrong-puzzle to rejected (AC-55)', async () => {
    stubFetch(json(errorBody('wrong-puzzle'), 400));
    expect(await failureOf(createHttpApi().solve(solveReq))).toEqual({
      kind: 'rejected',
      code: 'wrong-puzzle',
    });
  });

  it.each([
    [401, 'logged-out'],
    [409, 'revealed'],
    [404, 'unbound-post'],
  ] as const)('maps a %i %s response to rejected', async (status, code) => {
    stubFetch(json(errorBody(code), status));
    expect(await failureOf(createHttpApi().game())).toEqual({ kind: 'rejected', code });
  });

  it('maps a 404 with a non-JSON body (a route not built yet) to rejected', async () => {
    stubFetch(new Response('404 Not Found', { status: 404 }));
    const failure = await failureOf(createHttpApi().reveal({ puzzle: 3 }));
    expect(failure.kind).toBe('rejected');
  });

  it('maps a 4xx whose error code is unknown to rejected rather than crashing', async () => {
    stubFetch(json({ error: 'teapot', message: 'x' }, 418));
    expect((await failureOf(createHttpApi().game())).kind).toBe('rejected');
  });

  it('keeps the share text of a failed comment so the copy box can offer it', async () => {
    stubFetch(json({ ...errorBody('comment-failed'), text: 'Signal 3: 4 parts' }, 502));
    expect(await failureOf(createHttpApi().share({ puzzle: 3 }))).toEqual({
      kind: 'rejected',
      code: 'comment-failed',
      text: 'Signal 3: 4 parts',
    });
  });
});

describe('network errors and 5xx reject as unavailable', () => {
  it('maps a thrown fetch to { kind: unavailable } (AC-52)', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    expect(await failureOf(createHttpApi().solve(solveReq))).toEqual({ kind: 'unavailable' });
  });

  it('maps a 503 to { kind: unavailable } (AC-52)', async () => {
    stubFetch(new Response('', { status: 503 }));
    expect(await failureOf(createHttpApi().solve(solveReq))).toEqual({ kind: 'unavailable' });
  });

  it('maps a 500 server-error body to unavailable', async () => {
    stubFetch(json(errorBody('server-error'), 500));
    expect(await failureOf(createHttpApi().game())).toEqual({ kind: 'unavailable' });
  });

  it('maps a 2xx whose body is not JSON to unavailable', async () => {
    stubFetch(new Response('<html>gateway</html>', { status: 200 }));
    expect(await failureOf(createHttpApi().splash())).toEqual({ kind: 'unavailable' });
  });

  it('maps a 2xx whose body is not an object to unavailable', async () => {
    stubFetch(json(['nope']));
    expect(await failureOf(createHttpApi().game())).toEqual({ kind: 'unavailable' });
  });

  it('maps a failed tutorialDone the same way', async () => {
    stubFetch(new Response('', { status: 502 }));
    expect(await failureOf(createHttpApi().tutorialDone())).toEqual({ kind: 'unavailable' });
  });
});
