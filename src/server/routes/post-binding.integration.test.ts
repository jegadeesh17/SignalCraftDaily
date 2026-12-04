import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Hono } from 'hono';
import type { GameResponse, SolveResponse, SplashResponse } from '../../shared/api';
import { getPuzzle, puzzleCount } from '../../shared/puzzles/library';
import { createApp } from '../app';
import { createDailyPoster } from '../daily/poster';
import { createGameService } from '../game/service';
import type { RequestCtx } from '../platform/context';
import { createFakeReddit } from '../platform/fake-reddit';
import { createMemoryRedis } from '../store/memory-redis';
import { createResultStore } from '../store/results';

const LAUNCH = '2026-12-08';
/** 2026-12-10 is the third day after launch, so today is puzzle 3. */
const DAY_THREE = new Date('2026-12-10T12:00:00Z');
const MODERATOR: RequestCtx = { subredditName: 'test_sub' };

const devvit = JSON.parse(
  readFileSync(new URL('../../../devvit.json', import.meta.url), 'utf8'),
) as {
  menu: { items: Array<{ endpoint: string }> };
  forms: Record<string, string>;
};

function puzzle(n: number) {
  const found = getPuzzle(n);
  if (found === undefined) throw new Error(`puzzle ${n} is missing from the library`);
  return found;
}

function setup(clockAt: () => Date = () => DAY_THREE) {
  const clock = clockAt;
  const redis = createMemoryRedis(clock);
  const store = createResultStore(redis, { now: clock });
  const reddit = createFakeReddit();
  const scheduler = { list: async () => [], cancel: async () => undefined };
  const poster = createDailyPoster({ redis, store, reddit, scheduler, clock, launch: LAUNCH });
  const service = createGameService({ store, reddit, clock, launch: LAUNCH });
  let current: RequestCtx = MODERATOR;
  const app = createApp({
    service,
    readCtx: () => current,
    internal: { poster, clock, launch: LAUNCH, readCtx: () => current },
  });
  return {
    app,
    store,
    reddit,
    viewAs: (next: RequestCtx) => {
      current = next;
    },
  };
}

async function post(app: Hono, path: string, body: unknown): Promise<Response> {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw,
  });
}

async function submitForm(app: Hono, body: unknown): Promise<Response> {
  return post(app, '/internal/form/create-post', body);
}

interface UiBody {
  navigateTo?: string;
  showToast?: { text: string; appearance: string };
}

async function uiBody(res: Response): Promise<UiBody> {
  return (await res.json()) as UiBody;
}

/** The title format of the daily post (AC-68), with its middle dots. */
function titleOf(n: number): string {
  return `SignalCraft #${n} · daily circuit puzzle · Par ${puzzle(n).par}`;
}

describe('moderator menu and form match the app manifest (AC-72)', () => {
  it('the menu item and form endpoints the manifest declares are served', async () => {
    const { app } = setup();
    for (const item of devvit.menu.items) {
      const res = await post(app, item.endpoint, {});
      expect(res.status, item.endpoint).toBe(200);
    }
    const formPath = devvit.forms.createPost;
    expect(formPath).toBeDefined();
    const res = await post(app, formPath ?? '', { puzzle: 1 });
    expect(res.status).toBe(200);
  });

  it('the form the menu opens is named as the manifest declares it, with a required number field', async () => {
    const { app } = setup();
    const res = await post(app, devvit.menu.items[0]?.endpoint ?? '', {});
    const body = (await res.json()) as {
      showForm: { name: string; form: { fields: Array<Record<string, unknown>> } };
    };
    expect(body.showForm.name).toBe(Object.keys(devvit.forms)[0]);
    expect(body.showForm.form.fields[0]).toMatchObject({
      type: 'number',
      name: 'puzzle',
      required: true,
      defaultValue: 3,
    });
  });

  it('the default is today\'s puzzle, held to the library at both ends', async () => {
    const late = setup(() => new Date('2027-01-15T12:00:00Z'));
    const lateBody = (await (await post(late.app, '/internal/menu/create-post', {})).json()) as {
      showForm: { form: { fields: Array<{ defaultValue: number }> } };
    };
    expect(lateBody.showForm.form.fields[0]?.defaultValue).toBe(puzzleCount());

    const early = setup(() => new Date('2026-11-01T12:00:00Z'));
    const earlyBody = (await (await post(early.app, '/internal/menu/create-post', {})).json()) as {
      showForm: { form: { fields: Array<{ defaultValue: number }> } };
    };
    expect(earlyBody.showForm.form.fields[0]?.defaultValue).toBe(1);
  });
});

describe('creating a post for a puzzle (AC-68, AC-72)', () => {
  it('creates one post titled for the puzzle, binds it, and navigates there', async () => {
    const { app, reddit, store } = setup();
    const res = await submitForm(app, { puzzle: 3 });
    expect(res.status).toBe(200);
    const body = await uiBody(res);
    expect(body.navigateTo).toBe('https://www.reddit.com/r/test_sub/comments/fake1');
    expect(body.showToast).toEqual({ text: 'Created SignalCraft #3.', appearance: 'success' });

    const calls = reddit.callsTo('createPuzzlePost');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual([titleOf(3)]);
    expect(await store.puzzleForPost('t3_fake1')).toBe(3);
  });

  it('accepts the number as a form string as well as a number', async () => {
    const { app, reddit } = setup();
    const body = await uiBody(await submitForm(app, { puzzle: '3' }));
    expect(body.navigateTo).toBe('https://www.reddit.com/r/test_sub/comments/fake1');
    expect(reddit.callsTo('createPuzzlePost')[0]?.args).toEqual([titleOf(3)]);
  });

  it('the player opens the new post and sees its puzzle, with no solution in the bodies', async () => {
    const { app, viewAs } = setup();
    await submitForm(app, { puzzle: 3 });

    viewAs({ userId: 't2_ada', username: 'ada', postId: 't3_fake1', subredditName: 'test_sub' });
    const splash = (await (await app.request('/api/splash')).json()) as SplashResponse;
    expect(splash.puzzle).toEqual({
      number: 3,
      par: puzzle(3).par,
      difficulty: puzzle(3).difficulty,
      rows: [...puzzle(3).rows],
    });

    const game = (await (await app.request('/api/game')).json()) as GameResponse;
    expect(game.puzzle.number).toBe(3);
    expect(game.puzzle.tray).toEqual(puzzle(3).tray);
    expect(game.puzzle.dateUtc).toBe('2026-12-10');

    const solved = await post(app, '/api/solve', { puzzle: 3, placements: puzzle(3).solution });
    expect(solved.status).toBe(200);
    expect(((await solved.json()) as SolveResponse).best.rank).toBe('par');

    const wrong = await post(app, '/api/solve', { puzzle: 1, placements: puzzle(1).solution });
    expect(wrong.status).toBe(400);
  });

  it('AC-69: a second submit for the same puzzle opens the existing post and creates nothing', async () => {
    const { app, reddit } = setup();
    await submitForm(app, { puzzle: 3 });
    const body = await uiBody(await submitForm(app, { puzzle: 3 }));
    expect(body.navigateTo).toBe('https://www.reddit.com/r/test_sub/comments/fake1');
    expect(body.showToast?.text).toBe('SignalCraft #3 already has a post.');
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('AC-69: the binding outlives the claim lifetime, so a later submit still finds the post', async () => {
    let now = DAY_THREE;
    const { app, reddit } = setup(() => now);
    await submitForm(app, { puzzle: 3 });
    now = new Date(DAY_THREE.getTime() + 60 * 60_000);
    const body = await uiBody(await submitForm(app, { puzzle: 3 }));
    expect(body.showToast?.text).toBe('SignalCraft #3 already has a post.');
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('AC-69: two submits at the same time create one post', async () => {
    const { app, reddit } = setup();
    const [first, second] = await Promise.all([
      submitForm(app, { puzzle: 4 }).then(uiBody),
      submitForm(app, { puzzle: 4 }).then(uiBody),
    ]);
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
    const url = 'https://www.reddit.com/r/test_sub/comments/fake1';
    const heldText = 'SignalCraft #4 is already being posted. Try again in a minute.';
    for (const outcome of [first, second]) {
      const settled = outcome.navigateTo === url || outcome.showToast?.text === heldText;
      expect(settled, JSON.stringify(outcome)).toBe(true);
    }
    expect([first, second].some((o) => o.navigateTo === url)).toBe(true);
  });
});

describe('invalid form input and missing puzzles (AC-72)', () => {
  it('a number that is not in the library creates nothing and says how many exist', async () => {
    const { app, reddit } = setup();
    for (const n of [99, puzzleCount() + 1]) {
      const body = await uiBody(await submitForm(app, { puzzle: n }));
      expect(body.navigateTo).toBeUndefined();
      expect(body.showToast?.text).toBe(
        `There is no puzzle ${n} yet. The library has ${puzzleCount()}.`,
      );
    }
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
  });

  it('a value that is not a whole number of 1 or more gets a toast and never reaches Reddit', async () => {
    const { app, reddit } = setup();
    const bodies: unknown[] = [{}, { puzzle: 'abc' }, { puzzle: '' }, { puzzle: ' ' }, { puzzle: 0 }, { puzzle: -2 }, { puzzle: 1.5 }, { puzzle: true }, 'not json'];
    for (const body of bodies) {
      const res = await submitForm(app, body);
      expect(res.status, JSON.stringify(body)).toBe(200);
      expect((await uiBody(res)).showToast?.text).toBe('Enter a puzzle number of 1 or more.');
    }
    const empty = await app.request('/internal/form/create-post', { method: 'POST' });
    expect((await uiBody(empty)).showToast?.text).toBe('Enter a puzzle number of 1 or more.');
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(0);
  });
});

describe('a failed create (AC-69)', () => {
  it('a Reddit failure shows a retry toast, releases the claim, and the next submit creates the post', async () => {
    const { app, reddit, store } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      reddit.failWith('createPuzzlePost', new Error('simulated Reddit outage'));
      const failed = await uiBody(await submitForm(app, { puzzle: 2 }));
      expect(failed.navigateTo).toBeUndefined();
      expect(failed.showToast?.text).toBe('Could not create the post. Try again.');
      expect(logged).toHaveBeenCalled();
      expect(await store.puzzleForPost('t3_fake1')).toBeNull();

      reddit.failWith('createPuzzlePost', null);
      const retried = await uiBody(await submitForm(app, { puzzle: 2 }));
      expect(retried.navigateTo).toBe('https://www.reddit.com/r/test_sub/comments/fake1');
      expect(retried.showToast?.text).toBe('Created SignalCraft #2.');
      expect(await store.puzzleForPost('t3_fake1')).toBe(2);
    } finally {
      logged.mockRestore();
    }
  });
});
