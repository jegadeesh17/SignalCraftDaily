import { context } from '@devvit/web/server';

/** The parts of the Devvit request context the server uses. */
export interface RequestCtx {
  userId?: string;
  username?: string;
  postId?: string;
  subredditName: string;
}

/**
 * Reads the context of the request being handled. Logged-out viewers have no
 * `userId` or `username`; a request outside a post has no `postId`.
 */
export function readRequestCtx(): RequestCtx {
  const ctx: RequestCtx = { subredditName: context.subredditName };
  if (context.userId) ctx.userId = context.userId;
  if (context.username) ctx.username = context.username;
  if (context.postId) ctx.postId = context.postId;
  return ctx;
}
