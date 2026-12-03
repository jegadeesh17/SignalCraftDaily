import { context, reddit } from '@devvit/web/server';

/** What the app asks of Reddit (ADR-0008). Everything else in the server goes through this seam. */
export interface RedditActions {
  createPuzzlePost(title: string): Promise<{ postId: string }>;
  commentAsPlayer(postId: string, text: string): Promise<{ commentId: string }>;
  currentFlair(username: string): Promise<string | null>;
  /** `null` clears the flair. Resolves `'unavailable'` when the subreddit does not allow it. */
  setFlairText(username: string, text: string | null): Promise<'ok' | 'unavailable'>;
}

/** Fullname of a post, the form `submitComment` accepts. */
type PostFullname = `t3_${string}`;

function isPostFullname(id: string): id is PostFullname {
  return /^t3_\w+$/.test(id);
}

function requireText(value: string, what: string): string {
  if (value.trim() === '') throw new Error(`${what} must not be empty`);
  return value;
}

/** The live adapter. Call shapes were verified on a test subreddit (ADR-0008). */
export function createRedditActions(): RedditActions {
  return {
    async createPuzzlePost(title) {
      requireText(title, 'title');
      const post = await reddit.submitCustomPost({ title });
      return { postId: post.id };
    },

    async commentAsPlayer(postId, text) {
      requireText(text, 'text');
      if (!isPostFullname(postId)) throw new Error(`postId must be a post id like t3_abc, got "${postId}"`);
      // runAs USER needs permissions.reddit.asUser: ["SUBMIT_COMMENT"] in devvit.json.
      const comment = await reddit.submitComment({ id: postId, text, runAs: 'USER' });
      return { commentId: comment.id };
    },

    async currentFlair(username) {
      requireText(username, 'username');
      const user = await reddit.getUserByUsername(username);
      const flair = await user?.getUserFlairBySubreddit(context.subredditName);
      const text = flair?.flairText;
      return text !== undefined && text !== '' ? text : null;
    },

    async setFlairText(username, text) {
      requireText(username, 'username');
      const subredditName = context.subredditName;
      try {
        // Both calls run as the app account, not as the player (ADR-0008).
        // @devvit/reddit exposes removeUserFlair(subredditName, username) for clearing;
        // still to be verified on a live subreddit (falling back to empty text in setUserFlair if needed).
        if (text === null) await reddit.removeUserFlair(subredditName, username);
        else await reddit.setUserFlair({ subredditName, username, text });
        return 'ok';
      } catch (error) {
        // A flair failure never blocks the game (ADR-0008): log it and report unavailable.
        console.error('setFlairText failed', error);
        return 'unavailable';
      }
    },
  };
}
