import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SolveRequest, SolveResponse } from '../../shared/api';
import type { ApiFailure } from '../api/gameApi';
import { createLocalStore } from '../storage/local';
import type { StorageLike } from '../storage/local';
import { createSaveQueue } from './save-queue';
import type { SaveStatus } from './save-queue';

const REQUEST: SolveRequest = {
  puzzle: 3,
  placements: [{ row: 1, col: 1, part: 'bend', orientation: 2 }],
};
const RESPONSE: SolveResponse = {
  improved: true,
  best: { parts: 1, rank: 'par', placements: REQUEST.placements },
  streak: 1,
  stats: null,
  flairPrompt: null,
};
const down: ApiFailure = { kind: 'unavailable' };
const refused: ApiFailure = { kind: 'rejected', code: 'not-solved' };

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function setup(results: (ApiFailure | SolveResponse)[]) {
  const storage = memory();
  const store = createLocalStore(storage);
  const statuses: SaveStatus[] = [];
  const send = vi.fn((_req: SolveRequest) => {
    const next = results.shift();
    if (next === undefined) throw new Error('unexpected extra request');
    return 'kind' in next ? Promise.reject(next) : Promise.resolve(next);
  });
  const queue = createSaveQueue({
    send,
    store,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    onChange: (s) => statuses.push(s),
  });
  return { queue, send, statuses, storage, store };
}

describe('save queue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('AC-50 sends the puzzle number and the placements only', async () => {
    const { queue, send } = setup([RESPONSE]);
    await queue.submit(REQUEST);
    expect(send).toHaveBeenCalledWith({ puzzle: 3, placements: REQUEST.placements });
  });

  it('AC-52 retries an unavailable save after 2, 4 and 8 seconds, then clears the note on success', async () => {
    const { queue, send, statuses } = setup([down, down, down, RESPONSE]);
    const first = await queue.submit(REQUEST);
    expect(first).toEqual({ kind: 'unavailable' });
    expect(statuses.at(-1)).toEqual({ kind: 'retrying', retryInMs: 2000 });

    await vi.advanceTimersByTimeAsync(1999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toEqual({ kind: 'retrying', retryInMs: 4000 });

    await vi.advanceTimersByTimeAsync(4000);
    expect(send).toHaveBeenCalledTimes(3);
    expect(statuses.at(-1)).toEqual({ kind: 'retrying', retryInMs: 8000 });

    await vi.advanceTimersByTimeAsync(8000);
    expect(send).toHaveBeenCalledTimes(4);
    expect(statuses.at(-1)).toEqual({ kind: 'saved', response: RESPONSE });
  });

  it('AC-53 offers Retry after the last automatic retry and keeps the save in local storage', async () => {
    const { queue, send, statuses, store } = setup([down, down, down, down]);
    await queue.submit(REQUEST);
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 8000);
    expect(send).toHaveBeenCalledTimes(4);
    expect(statuses.at(-1)).toEqual({ kind: 'failed' });
    expect(store.loadPending(3)).toEqual(REQUEST);
  });

  it('AC-53 the Retry button makes one manual attempt, and clears the pending save on success', async () => {
    const { queue, send, statuses, store } = setup([down, down, down, down, RESPONSE]);
    await queue.submit(REQUEST);
    await vi.advanceTimersByTimeAsync(14000);
    await queue.retry();
    expect(send).toHaveBeenCalledTimes(5);
    expect(statuses.at(-1)).toEqual({ kind: 'saved', response: RESPONSE });
    expect(store.loadPending(3)).toBeNull();
  });

  it('a failed manual retry goes straight back to failed without queueing more', async () => {
    const { queue, send, statuses } = setup([down, down, down, down, down]);
    await queue.submit(REQUEST);
    await vi.advanceTimersByTimeAsync(14000);
    await queue.retry();
    await vi.advanceTimersByTimeAsync(60000);
    expect(send).toHaveBeenCalledTimes(5);
    expect(statuses.at(-1)).toEqual({ kind: 'failed' });
  });

  it('AC-51 never retries a rejected save and forgets it', async () => {
    const { queue, send, statuses, store } = setup([refused]);
    const outcome = await queue.submit(REQUEST);
    expect(outcome.kind).toBe('rejected');
    await vi.advanceTimersByTimeAsync(60000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)?.kind).toBe('rejected');
    expect(store.loadPending(3)).toBeNull();
  });

  it('AC-53 resends a pending save left by an earlier visit, and does nothing when there is none', async () => {
    const first = setup([down]);
    await first.queue.submit(REQUEST);
    first.queue.dispose();

    const store = createLocalStore(first.storage);
    const send = vi.fn(() => Promise.resolve(RESPONSE));
    const queue = createSaveQueue({
      send,
      store,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      onChange: () => undefined,
    });
    expect(queue.resume(4)).toBeNull();
    const resumed = queue.resume(3);
    expect(resumed).not.toBeNull();
    expect((await resumed)?.kind).toBe('saved');
    expect(send).toHaveBeenCalledWith(REQUEST);
    expect(store.loadPending(3)).toBeNull();
  });

  it('a newer save replaces a queued retry of an older one', async () => {
    const { queue, send } = setup([down, RESPONSE]);
    await queue.submit(REQUEST);
    await queue.submit({ ...REQUEST, puzzle: 3 });
    await vi.advanceTimersByTimeAsync(60000);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
