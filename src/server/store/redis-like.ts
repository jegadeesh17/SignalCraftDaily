/**
 * The narrow subset of the Devvit Redis client the results store uses.
 *
 * Names and shapes were checked against the installed `@devvit/redis` types:
 * every method below exists on `RedisClient` with the same name and a
 * compatible signature, so `context.redis` (or the `redis` export of
 * `@devvit/web/server`) is assignable to `RedisLike` without an adapter.
 * Two details the types leave open:
 *
 * - `set` resolves to a string in the types, and nothing documents what a
 *   failed `nx` write returns. Callers must not branch on the value; the store
 *   reads the key back when it needs to know who won.
 * - `zRange` requires the `by` option; only `by: 'score'` is part of this
 *   subset.
 *
 * `expiration` is an absolute `Date`, not a number of seconds.
 */
export interface RedisSetOptions {
  /** Only write when the key does not exist. */
  nx?: boolean;
  /** The key disappears at this time. */
  expiration?: Date;
}

export interface RedisZMember {
  member: string;
  score: number;
}

export interface RedisLike {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, options?: RedisSetOptions): Promise<string>;
  del(...keys: string[]): Promise<void>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hDel(key: string, fields: string[]): Promise<number>;
  zAdd(key: string, ...members: RedisZMember[]): Promise<number>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  /** Members whose score is between `min` and `max`, lowest score first. */
  zRange(
    key: string,
    min: number | string,
    max: number | string,
    options: { by: 'score' },
  ): Promise<RedisZMember[]>;
  zRem(key: string, members: string[]): Promise<number>;
}
