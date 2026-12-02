import type { ClientPlatform } from './platform';

export interface BrowserPlatformOptions {
  /** Where `expand` goes. Defaults to `game.html` next to the current page, keeping the query string. */
  gameUrl?: string;
  navigate?: (url: string) => void;
  /** Stands in for Reddit's login prompt. */
  showLogin?: () => void;
  /** Whether commenting as the player is allowed. Defaults to true. */
  canComment?: boolean;
  writeClipboard?: (text: string) => Promise<void>;
}

/**
 * The prototype adapter, for a plain browser tab: expanding navigates to the
 * game page, and the Reddit-only features are stand-ins.
 */
export function createBrowserPlatform(options: BrowserPlatformOptions = {}): ClientPlatform {
  const navigate = options.navigate ?? ((url: string) => window.location.assign(url));
  const writeClipboard =
    options.writeClipboard ?? ((text: string) => navigator.clipboard.writeText(text));
  return {
    expand: () => {
      const url = options.gameUrl ?? new URL(`game.html${window.location.search}`, window.location.href).href;
      navigate(url);
    },
    canCommentAsPlayer: () => Promise.resolve(options.canComment ?? true),
    showLogin: options.showLogin ?? (() => window.alert('Reddit login prompt (prototype stand-in)')),
    copy: writeClipboard,
  };
}

/** Reads `?comment=denied` so the prototype can show the declined-permission path. */
export function browserPlatformFromLocation(search: string): ClientPlatform {
  const params = new URLSearchParams(search);
  return createBrowserPlatform({ canComment: params.get('comment') !== 'denied' });
}
