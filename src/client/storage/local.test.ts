import { describe, expect, it } from 'vitest';
import { createLocalStore } from './local';
import type { StorageLike } from './local';

const memory = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
};
const throwing: StorageLike = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};
const placement = { row: 1, col: 1, part: 'bend', orientation: 2 } as const;

describe('local storage', () => {
  it('uses the documented keys', () => {
    const storage = memory();
    const store = createLocalStore(storage);
    store.saveDraft(3, [placement]);
    store.savePending({ puzzle: 3, placements: [placement] });
    store.markTutorialDone();
    store.markRemoveHintSeen();
    store.setMuted(true);
    expect([...storage.data.keys()].sort()).toEqual([
      'signalcraft:v1:board:3',
      'signalcraft:v1:hint-remove',
      'signalcraft:v1:muted',
      'signalcraft:v1:pending:3',
      'signalcraft:v1:tutorial',
    ]);
  });

  it('AC-61 round-trips a draft and drops it when emptied', () => {
    const store = createLocalStore(memory());
    store.saveDraft(3, [placement]);
    expect(store.loadDraft(3)).toEqual([placement]);
    store.saveDraft(3, []);
    expect(store.loadDraft(3)).toBeNull();
  });

  it('AC-27 remembers a finished tutorial', () => {
    const store = createLocalStore(memory());
    expect(store.tutorialDone()).toBe(false);
    store.markTutorialDone();
    expect(store.tutorialDone()).toBe(true);
  });

  it('AC-92 persists mute preference and ignores corrupt values', () => {
    const storage = memory();
    const store = createLocalStore(storage);
    expect(store.muted()).toBe(false);
    store.setMuted(true);
    expect(store.muted()).toBe(true);
    expect(storage.getItem('signalcraft:v1:muted')).toBe('1');
    store.setMuted(false);
    expect(store.muted()).toBe(false);
    storage.setItem('signalcraft:v1:muted', 'corrupt');
    expect(store.muted()).toBe(false);
  });

  it('ignores and removes corrupt entries instead of throwing', () => {
    const storage = memory();
    storage.setItem('signalcraft:v1:board:3', '{not json');
    storage.setItem('signalcraft:v1:pending:3', JSON.stringify({ puzzle: 3, placements: 'x' }));
    const store = createLocalStore(storage);
    expect(store.loadDraft(3)).toBeNull();
    expect(store.loadPending(3)).toBeNull();
    expect(storage.data.has('signalcraft:v1:board:3')).toBe(false);
  });

  it('ignores a pending save stored for a different puzzle', () => {
    const storage = memory();
    storage.setItem('signalcraft:v1:pending:3', JSON.stringify({ puzzle: 4, placements: [] }));
    expect(createLocalStore(storage).loadPending(3)).toBeNull();
  });

  it('survives storage that throws on every access', () => {
    const store = createLocalStore(throwing);
    expect(() => {
      store.saveDraft(3, [placement]);
      store.savePending({ puzzle: 3, placements: [] });
      store.clearDraft(3);
      store.clearPending(3);
      store.markTutorialDone();
      store.markRemoveHintSeen();
      store.setMuted(true);
    }).not.toThrow();
    expect(store.loadDraft(3)).toBeNull();
    expect(store.tutorialDone()).toBe(false);
    expect(store.muted()).toBe(false);
  });

  it('works with no storage at all', () => {
    const store = createLocalStore(null);
    store.saveDraft(3, [placement]);
    expect(store.loadDraft(3)).toBeNull();
  });
});
