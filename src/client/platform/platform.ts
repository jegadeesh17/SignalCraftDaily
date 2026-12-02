/** The client's only way to reach Reddit's own client features. */
export interface ClientPlatform {
  /** Opens the expanded game view. Must be called from a user gesture. */
  expand(e: Event): void;
  /** Whether the app may post a comment as the player. Must be called from a user gesture. */
  canCommentAsPlayer(e: Event): Promise<boolean>;
  /** Opens Reddit's login prompt. */
  showLogin(): void;
  /** Puts text on the clipboard; rejects when the browser refuses. */
  copy(text: string): Promise<void>;
}
