import type { FlairChoice, FlairPrompt } from '../../shared/api';
import type { RedditActions } from '../platform/reddit';
import type { ResultStore } from '../store/results';

const STREAK_FLAIR_PREFIX = 'SignalCraft streak ';

export interface FlairDeps {
  store: ResultStore;
  reddit: RedditActions;
}

/** Formats the subreddit flair text for a player's current streak. */
export function streakFlairText(streak: number): string {
  return `${STREAK_FLAIR_PREFIX}${streak}`;
}

/** True when `text` is a streak flair previously written by SignalCraft. */
export function isOwnStreakFlair(text: string | null): boolean {
  return text !== null && /^SignalCraft streak \d+$/.test(text);
}

/** Normalizes an existing flair string for prompts and `prevFlair` storage (AC-117). */
function nonOwnFlair(text: string | null): string | null {
  if (text === null || text === '' || isOwnStreakFlair(text)) return null;
  return text;
}

function usableUsername(username: string | undefined): string | null {
  return username !== undefined && username.trim() !== '' ? username : null;
}

async function markUnavailable(store: ResultStore, userId: string, reason: unknown): Promise<'unavailable'> {
  console.error('flair action failed', reason);
  try {
    await store.setPref(userId, { flair: 'unavailable' });
  } catch (storeError) {
    console.error('failed to record unavailable flair pref', storeError);
  }
  return 'unavailable';
}

async function readNonOwnFlair(
  deps: FlairDeps,
  userId: string,
  username: string | undefined,
): Promise<{ ok: true; currentFlair: string | null } | { ok: false }> {
  const name = usableUsername(username);
  if (name === null) {
    await markUnavailable(deps.store, userId, new Error('missing username for flair lookup'));
    return { ok: false };
  }
  try {
    const raw = await deps.reddit.currentFlair(name);
    return { ok: true, currentFlair: nonOwnFlair(raw) };
  } catch (error) {
    await markUnavailable(deps.store, userId, error);
    return { ok: false };
  }
}

async function writeFlair(
  deps: FlairDeps,
  userId: string,
  username: string | undefined,
  text: string | null,
): Promise<boolean> {
  const name = usableUsername(username);
  if (name === null) {
    await markUnavailable(deps.store, userId, new Error('missing username for flair update'));
    return false;
  }
  try {
    const status = await deps.reddit.setFlairText(name, text);
    if (status === 'unavailable') {
      await markUnavailable(deps.store, userId, new Error('subreddit flair unavailable'));
      return false;
    }
    return true;
  } catch (error) {
    await markUnavailable(deps.store, userId, error);
    return false;
  }
}

/**
 * Returns the game view's flair state and prompt. Only today's already-solved
 * puzzle with an unanswered (`'unset'`) preference triggers a Reddit flair read.
 */
export async function promptOnGame(
  deps: FlairDeps,
  input: {
    userId: string;
    username: string | undefined;
    isToday: boolean;
    state: 'new' | 'solved' | 'revealed';
    flair: FlairChoice;
  },
): Promise<{ flair: FlairChoice; flairPrompt: FlairPrompt | null }> {
  if (!input.isToday || input.state !== 'solved' || input.flair !== 'unset') {
    return { flair: input.flair, flairPrompt: null };
  }
  const read = await readNonOwnFlair(deps, input.userId, input.username);
  if (!read.ok) {
    return { flair: 'unavailable', flairPrompt: null };
  }
  return { flair: 'unset', flairPrompt: { currentFlair: read.currentFlair } };
}

/**
 * Runs after a verified solve is recorded: prompts on the first on-day solve
 * when `'unset'`, or updates the streak flair after a streak change when `'on'`.
 * Never throws on Reddit flair failures (AC-81).
 */
export async function afterSolve(
  deps: FlairDeps,
  input: {
    userId: string;
    username: string | undefined;
    flair: FlairChoice;
    firstOnDay: boolean;
    streakChanged: boolean;
    streak: number;
  },
): Promise<FlairPrompt | null> {
  if (input.firstOnDay && input.flair === 'unset') {
    const read = await readNonOwnFlair(deps, input.userId, input.username);
    return read.ok ? { currentFlair: read.currentFlair } : null;
  }
  if (input.streakChanged && input.flair === 'on') {
    await writeFlair(deps, input.userId, input.username, streakFlairText(input.streak));
  }
  return null;
}

/**
 * Runs after a reveal is recorded: updates the streak flair to 0 when an
 * on-day reveal dropped a streak and flair preference is `'on'` (AC-111, AC-81).
 */
export async function afterReveal(
  deps: FlairDeps,
  input: {
    userId: string;
    username: string | undefined;
    flair: FlairChoice;
    streakChanged: boolean;
    streak: number;
  },
): Promise<void> {
  if (input.streakChanged && input.flair === 'on') {
    await writeFlair(deps, input.userId, input.username, streakFlairText(input.streak));
  }
}

/**
 * Applies a player's explicit flair prompt choice or switch toggle (AC-111, AC-112).
 * Turning on saves `prevFlair` (excluding our own streak text); turning off
 * from `'on'` restores `prevFlair` or clears flair; "Not now" from `'unset'`
 * stores `'off'` without touching Reddit.
 */
export async function toggleFlair(
  deps: FlairDeps,
  input: {
    userId: string;
    username: string | undefined;
    on: boolean;
    today: number;
  },
): Promise<FlairChoice> {
  const view = await deps.store.playerView(input.userId, 1, input.today);

  if (input.on) {
    let prevFlair = view.prevFlair;
    if (view.flair !== 'on') {
      const read = await readNonOwnFlair(deps, input.userId, input.username);
      if (!read.ok) return 'unavailable';
      prevFlair = read.currentFlair;
    }
    const ok = await writeFlair(deps, input.userId, input.username, streakFlairText(view.streak));
    if (!ok) return 'unavailable';
    if (view.flair !== 'on') {
      await deps.store.setPref(input.userId, { flair: 'on', prevFlair });
    }
    return 'on';
  }

  if (view.flair === 'on') {
    const ok = await writeFlair(deps, input.userId, input.username, view.prevFlair);
    if (!ok) return 'unavailable';
    await deps.store.setPref(input.userId, { flair: 'off', prevFlair: null });
    return 'off';
  }

  if (view.flair === 'unset') {
    await deps.store.setPref(input.userId, { flair: 'off' });
    return 'off';
  }

  return view.flair;
}
