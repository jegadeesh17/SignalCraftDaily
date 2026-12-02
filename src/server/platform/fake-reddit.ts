import type { RedditActions } from './reddit';

export type RedditMethod = keyof RedditActions;

export interface RecordedCall {
  method: RedditMethod;
  args: unknown[];
}

/** What a failing method does: reject with an error, or (setFlairText only) resolve `'unavailable'`. */
export type FakeFailure = Error | 'unavailable' | null;

export interface FakeReddit extends RedditActions {
  /** Every call, in order, including the ones told to fail. */
  readonly calls: RecordedCall[];
  callsTo(method: RedditMethod): RecordedCall[];
  /** Makes `method` fail from now on; `null` turns the failure off. A bare call rejects with a generic error. */
  failWith(method: RedditMethod, failure?: FakeFailure): void;
}

/** An in-memory `RedditActions` for tests: records calls, holds one flair per user. */
export function createFakeReddit(options: { flairs?: Record<string, string> } = {}): FakeReddit {
  const calls: RecordedCall[] = [];
  const flairs = new Map<string, string>(Object.entries(options.flairs ?? {}));
  const failures = new Map<RedditMethod, Exclude<FakeFailure, null>>();
  let posts = 0;
  let comments = 0;

  function enter(method: RedditMethod, args: unknown[]): 'unavailable' | undefined {
    calls.push({ method, args });
    const failure = failures.get(method);
    if (failure === undefined) return undefined;
    if (failure === 'unavailable' && method === 'setFlairText') return 'unavailable';
    throw failure instanceof Error ? failure : new Error(`fake Reddit: ${method} failed`);
  }

  function requireText(value: string, what: string): void {
    if (value.trim() === '') throw new Error(`${what} must not be empty`);
  }

  return {
    calls,
    callsTo: (method) => calls.filter((call) => call.method === method),
    failWith(method, failure = new Error(`fake Reddit: ${method} failed`)) {
      if (failure === null) failures.delete(method);
      else failures.set(method, failure);
    },

    async createPuzzlePost(title) {
      requireText(title, 'title');
      enter('createPuzzlePost', [title]);
      posts += 1;
      return { postId: `t3_fake${posts}` };
    },

    async commentAsPlayer(postId, text) {
      requireText(text, 'text');
      enter('commentAsPlayer', [postId, text]);
      comments += 1;
      return { commentId: `t1_fake${comments}` };
    },

    async currentFlair(username) {
      requireText(username, 'username');
      enter('currentFlair', [username]);
      return flairs.get(username) ?? null;
    },

    async setFlairText(username, text) {
      requireText(username, 'username');
      if (enter('setFlairText', [username, text]) === 'unavailable') return 'unavailable';
      if (text === null) flairs.delete(username);
      else flairs.set(username, text);
      return 'ok';
    },
  };
}
