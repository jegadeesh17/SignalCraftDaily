import { isSolveRequest } from '../../shared/api';
import type { SolveRequest } from '../../shared/api';
import type { Placement } from '../../shared/engine';

/** The slice of `Storage` this app uses, so tests can inject a fake. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Everything the game keeps on this device. Each method swallows storage
 * failures (private mode, quota, blocked storage): the game plays on, it just
 * does not remember. Stored values are validated on read, so a stale or
 * hand-edited entry is ignored instead of breaking the board.
 */
export interface LocalStore {
  loadDraft(puzzle: number): Placement[] | null;
  saveDraft(puzzle: number, placements: readonly Placement[]): void;
  clearDraft(puzzle: number): void;
  loadPending(puzzle: number): SolveRequest | null;
  savePending(request: SolveRequest): void;
  clearPending(puzzle: number): void;
  tutorialDone(): boolean;
  markTutorialDone(): void;
  removeHintSeen(): boolean;
  markRemoveHintSeen(): void;
  muted(): boolean;
  setMuted(muted: boolean): void;
}

const PREFIX = 'signalcraft:v1:';
const keys = {
  draft: (n: number) => `${PREFIX}board:${n}`,
  pending: (n: number) => `${PREFIX}pending:${n}`,
  tutorial: `${PREFIX}tutorial`,
  hintRemove: `${PREFIX}hint-remove`,
  muted: `${PREFIX}muted`,
};

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createLocalStore(storage: StorageLike | null = browserStorage()): LocalStore {
  function read(key: string): string | null {
    try {
      return storage ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  }
  function write(key: string, value: string): void {
    try {
      storage?.setItem(key, value);
    } catch {
      // Storage is full or blocked: the game works without remembering.
    }
  }
  function remove(key: string): void {
    try {
      storage?.removeItem(key);
    } catch {
      // Nothing to clean up if storage is blocked.
    }
  }
  function readJson(key: string): unknown {
    const raw = read(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      remove(key);
      return null;
    }
  }

  return {
    loadDraft(puzzle) {
      const value = readJson(keys.draft(puzzle));
      if (!Array.isArray(value)) return null;
      return isSolveRequest({ puzzle, placements: value }) ? (value as Placement[]) : null;
    },
    saveDraft(puzzle, placements) {
      if (placements.length === 0) remove(keys.draft(puzzle));
      else write(keys.draft(puzzle), JSON.stringify(placements));
    },
    clearDraft: (puzzle) => remove(keys.draft(puzzle)),
    loadPending(puzzle) {
      const value = readJson(keys.pending(puzzle));
      return isSolveRequest(value) && value.puzzle === puzzle ? value : null;
    },
    savePending: (request) => write(keys.pending(request.puzzle), JSON.stringify(request)),
    clearPending: (puzzle) => remove(keys.pending(puzzle)),
    tutorialDone: () => read(keys.tutorial) === '1',
    markTutorialDone: () => write(keys.tutorial, '1'),
    removeHintSeen: () => read(keys.hintRemove) === '1',
    markRemoveHintSeen: () => write(keys.hintRemove, '1'),
    muted: () => read(keys.muted) === '1',
    setMuted: (muted) => (muted ? write(keys.muted, '1') : remove(keys.muted)),
  };
}
