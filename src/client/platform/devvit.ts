import { canRunAsUser, requestExpandedMode, showLoginPrompt } from '@devvit/web/client';
import type { ClientPlatform } from './platform';

function asMouseEvent(e: Event): MouseEvent {
  if (!(e instanceof MouseEvent)) {
    throw new TypeError('Expanding the game view needs the click event that triggered it');
  }
  return e;
}

/** The live adapter over `@devvit/web/client`. */
export function createDevvitPlatform(): ClientPlatform {
  return {
    expand: (e) => requestExpandedMode(asMouseEvent(e), 'game'),
    canCommentAsPlayer: (e) => canRunAsUser(e),
    showLogin: () => showLoginPrompt(),
    copy: (text) => navigator.clipboard.writeText(text),
  };
}
