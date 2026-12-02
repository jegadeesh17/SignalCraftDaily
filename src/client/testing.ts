import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ClientServices } from './boot';
import { createMockApiFromLocation } from './api/mock';

export interface FakePlatform {
  expand: Mock<(e: Event) => void>;
  canCommentAsPlayer: Mock<(e: Event) => Promise<boolean>>;
  showLogin: Mock<() => void>;
  copy: Mock<(text: string) => Promise<void>>;
}

/** Services for UI tests: the in-memory mock server with no latency, and a recording platform. */
export function testServices(query: string, canComment = true): { services: ClientServices; platform: FakePlatform } {
  const platform: FakePlatform = {
    expand: vi.fn(),
    canCommentAsPlayer: vi.fn(() => Promise.resolve(canComment)),
    showLogin: vi.fn(),
    copy: vi.fn(() => Promise.resolve()),
  };
  const api = createMockApiFromLocation(`?latency=0&${query}`, { sleep: () => Promise.resolve() });
  return { services: { api, platform }, platform };
}

/** Pretends the player's device has (or has not) asked for reduced motion. */
export function setReducedMotion(reduced: boolean, finePointer = false): void {
  window.matchMedia = ((media: string) => ({
    matches: media.includes('reduce') ? reduced : media.includes('fine') ? finePointer : false,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
    onchange: null,
  })) as unknown as typeof window.matchMedia;
}
