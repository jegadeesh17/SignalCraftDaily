import type { RedisLike, RedisSetOptions, RedisZMember } from './redis-like';

interface StringEntry {
  value: string;
  expiresAt: number | null;
}

/** Runs a synchronous operation and reports a thrown error as a rejection, like the real client. */
function promised<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => Promise<R> {
  return (...args) =>
    new Promise<R>((resolve) => {
      resolve(fn(...args));
    });
}

/**
 * An in-memory `RedisLike` for tests. Expiry is checked against `now`, so a
 * test can move time without sleeping. Each key holds one type; using a key as
 * the wrong type throws, as Redis does.
 */
export function createMemoryRedis(now: () => Date = () => new Date()): RedisLike {
  const strings = new Map<string, StringEntry>();
  const hashes = new Map<string, Map<string, string>>();
  const zsets = new Map<string, Map<string, number>>();

  function liveString(key: string): StringEntry | undefined {
    const entry = strings.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= now().getTime()) {
      strings.delete(key);
      return undefined;
    }
    return entry;
  }

  function assertFree(key: string, kind: 'string' | 'hash' | 'zset'): void {
    const taken =
      (kind !== 'string' && liveString(key) !== undefined) ||
      (kind !== 'hash' && hashes.has(key)) ||
      (kind !== 'zset' && zsets.has(key));
    if (taken) throw new Error(`WRONGTYPE: ${key} holds a different type`);
  }

  function hash(key: string, create: boolean): Map<string, string> | undefined {
    assertFree(key, 'hash');
    let h = hashes.get(key);
    if (h === undefined && create) {
      h = new Map();
      hashes.set(key, h);
    }
    return h;
  }

  function zset(key: string, create: boolean): Map<string, number> | undefined {
    assertFree(key, 'zset');
    let z = zsets.get(key);
    if (z === undefined && create) {
      z = new Map();
      zsets.set(key, z);
    }
    return z;
  }

  function bound(value: number | string): { value: number; exclusive: boolean } {
    if (typeof value === 'number') return { value, exclusive: false };
    const exclusive = value.startsWith('(');
    const text = exclusive ? value.slice(1) : value;
    if (text === '-inf') return { value: -Infinity, exclusive };
    if (text === '+inf' || text === 'inf') return { value: Infinity, exclusive };
    const parsed = Number(text);
    if (text.trim() === '' || Number.isNaN(parsed)) {
      throw new Error(`ERR min or max is not a float: ${value}`);
    }
    return { value: parsed, exclusive };
  }

  return {
    get: promised((key: string) => {
      assertFree(key, 'string');
      return liveString(key)?.value;
    }),

    set: promised((key: string, value: string, options?: RedisSetOptions) => {
      assertFree(key, 'string');
      if (options?.nx === true && liveString(key) !== undefined) return '';
      strings.set(key, { value, expiresAt: options?.expiration?.getTime() ?? null });
      return 'OK';
    }),

    del: promised((...keys: string[]) => {
      for (const key of keys) {
        strings.delete(key);
        hashes.delete(key);
        zsets.delete(key);
      }
    }),

    hGet: promised((key: string, field: string) => hash(key, false)?.get(field)),

    hSet: promised((key: string, fieldValues: Record<string, string>) => {
      const h = hash(key, true) as Map<string, string>;
      let added = 0;
      for (const [field, value] of Object.entries(fieldValues)) {
        if (!h.has(field)) added += 1;
        h.set(field, value);
      }
      return added;
    }),

    hGetAll: promised((key: string) => Object.fromEntries(hash(key, false) ?? [])),

    hDel: promised((key: string, fields: string[]) => {
      const h = hash(key, false);
      let removed = 0;
      for (const field of fields) if (h?.delete(field) === true) removed += 1;
      if (h?.size === 0) hashes.delete(key);
      return removed;
    }),

    zAdd: promised((key: string, ...members: RedisZMember[]) => {
      const z = zset(key, true) as Map<string, number>;
      let added = 0;
      for (const { member, score } of members) {
        if (!z.has(member)) added += 1;
        z.set(member, score);
      }
      return added;
    }),

    zScore: promised((key: string, member: string) => zset(key, false)?.get(member)),

    zCard: promised((key: string) => zset(key, false)?.size ?? 0),

    zRange: promised(
      (key: string, min: number | string, max: number | string, options: { by: 'score' }) => {
        if (options.by !== 'score') throw new Error('Only zRange by score is supported');
        const lo = bound(min);
        const hi = bound(max);
        const found: RedisZMember[] = [];
        for (const [member, score] of zset(key, false) ?? []) {
          const aboveMin = lo.exclusive ? score > lo.value : score >= lo.value;
          const belowMax = hi.exclusive ? score < hi.value : score <= hi.value;
          if (aboveMin && belowMax) found.push({ member, score });
        }
        found.sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : 1));
        return found;
      },
    ),

    zRem: promised((key: string, members: string[]) => {
      const z = zset(key, false);
      let removed = 0;
      for (const member of members) if (z?.delete(member) === true) removed += 1;
      if (z?.size === 0) zsets.delete(key);
      return removed;
    }),
  };
}
