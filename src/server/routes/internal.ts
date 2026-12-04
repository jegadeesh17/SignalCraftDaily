import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { puzzleNumberOn, utcDateOf } from '../../shared/calendar';
import { getPuzzle, puzzleCount } from '../../shared/puzzles/library';
import { puzzleLabel } from '../../shared/share';
import { DAILY_TASK_NAME } from '../daily/poster';
import type { DailyPoster } from '../daily/poster';
import type { RequestCtx } from '../platform/context';

export interface InternalDeps {
  poster: DailyPoster;
  clock: () => Date;
  launch: string;
  /** Reads the platform context of the request being handled. */
  readCtx: () => RequestCtx;
}

/** The form name declared under `forms` in devvit.json. */
const FORM_NAME = 'createPost';

/** Today's puzzle number, held to the puzzles that exist (dates before launch give 1). */
function defaultPuzzle(deps: InternalDeps): number {
  const today = puzzleNumberOn(utcDateOf(deps.clock()), deps.launch);
  return Math.min(Math.max(today, 1), Math.max(puzzleCount(), 1));
}

function toast(text: string): UiResponse {
  return { showToast: { text, appearance: 'neutral' } };
}

/** The post's address for `navigateTo`. */
function postUrl(subredditName: string, postId: string): string {
  return `https://www.reddit.com/r/${subredditName}/comments/${postId.replace(/^t3_/, '')}`;
}

/** Reads the puzzle number from the submitted form; anything but a whole number of 1 or more is rejected. */
function readPuzzleNumber(body: unknown): number | null {
  if (typeof body !== 'object' || body === null) return null;
  const raw = (body as { puzzle?: unknown }).puzzle;
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 ? n : null;
}

/** Reads the task name from a scheduled-task request body, or null if missing/malformed. */
function readTaskName(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const name = (body as { name?: unknown }).name;
  return typeof name === 'string' && name.trim() !== '' ? name : null;
}

/** The `/internal` routes the platform calls: menu, form, scheduler, and lifecycle triggers. */
export function createInternalRoutes(deps: InternalDeps): Hono {
  const { poster, clock, launch, readCtx } = deps;
  const internal = new Hono();

  async function handleLifecycleTrigger(label: string) {
    try {
      await poster.reconcileJobs();
    } catch (error) {
      console.error(`${label} job reconciliation failed`, error);
    }

    const today = puzzleNumberOn(utcDateOf(clock()), launch);
    if (getPuzzle(today) !== undefined) {
      try {
        await poster.ensurePost(today);
      } catch (error) {
        console.error(`${label} daily post failed for puzzle ${today}`, error);
      }
    }
    return {};
  }

  internal.post('/menu/create-post', (c) => {
    const response: UiResponse = {
      showForm: {
        name: FORM_NAME,
        form: {
          title: 'Create SignalCraft post',
          description: `Puzzles 1 to ${puzzleCount()} are in the library. If the puzzle already has a post, it opens instead.`,
          acceptLabel: 'Create post',
          fields: [
            {
              type: 'number',
              name: 'puzzle',
              label: 'Puzzle number',
              required: true,
              defaultValue: defaultPuzzle(deps),
            },
          ],
        },
      },
    };
    return c.json(response);
  });

  internal.post('/form/create-post', async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const n = readPuzzleNumber(body);
    if (n === null) return c.json(toast('Enter a puzzle number of 1 or more.'));

    try {
      const result = await poster.ensurePost(n);
      switch (result.status) {
        case 'no-puzzle':
          return c.json(toast(`There is no puzzle ${n} yet. The library has ${puzzleCount()}.`));
        case 'in-progress':
          return c.json(toast(`${puzzleLabel(n)} is already being posted. Try again in a minute.`));
        case 'created':
        case 'exists': {
          if (result.postId === undefined) throw new Error(`ensurePost(${n}) returned no post id`);
          const response: UiResponse = {
            navigateTo: postUrl(readCtx().subredditName, result.postId),
            showToast: {
              text: result.status === 'created' ? `Created ${puzzleLabel(n)}.` : `${puzzleLabel(n)} already has a post.`,
              appearance: 'success',
            },
          };
          return c.json(response);
        }
      }
    } catch (error) {
      console.error(`create-post form failed for puzzle ${n}`, error);
      return c.json(toast('Could not create the post. Try again.'));
    }
  });

  internal.post('/scheduler/daily-post', async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const taskName = readTaskName(body);
    if (taskName === DAILY_TASK_NAME) {
      await poster.runDaily(clock());
    } else {
      console.error(`unrecognised scheduled task: ${String(taskName)}`);
      try {
        await poster.reconcileJobs();
      } catch (error) {
        console.error('scheduled task job reconciliation failed', error);
      }
    }
    return c.json({});
  });

  internal.post('/triggers/on-app-install', async (c) =>
    c.json(await handleLifecycleTrigger('on-app-install')),
  );

  internal.post('/triggers/on-app-upgrade', async (c) =>
    c.json(await handleLifecycleTrigger('on-app-upgrade')),
  );

  return internal;
}
