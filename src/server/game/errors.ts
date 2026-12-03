import type { ErrorCode } from '../../shared/api';
import type { PlacementIssue } from '../../shared/engine';

const MESSAGES: Record<ErrorCode, string> = {
  'bad-request': 'The request is not valid.',
  'logged-out': 'Log in to do that.',
  'unbound-post': 'This post is not a puzzle post.',
  'wrong-puzzle': 'This request is for a different puzzle than the post.',
  'invalid-placements': 'The placements are not valid for this puzzle.',
  'not-solved': 'The placements do not solve the puzzle.',
  revealed: 'The solution was already revealed for this puzzle.',
  'already-solved': 'This puzzle is already solved.',
  'already-shared': 'This result was already shared.',
  'comment-failed': 'The comment could not be posted.',
  'server-error': 'Something went wrong on our side.',
};

/**
 * A failure the caller should see as an HTTP error: a contract `ErrorCode`, the
 * status to send and, for invalid placements, the issues found.
 */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly issues?: PlacementIssue[];
  readonly text?: string;

  constructor(
    code: ErrorCode,
    status: number,
    detail?: PlacementIssue[] | { issues?: PlacementIssue[]; text?: string },
  ) {
    super(MESSAGES[code]);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    if (Array.isArray(detail)) {
      this.issues = detail;
    } else if (detail !== undefined) {
      if (detail.issues !== undefined) this.issues = detail.issues;
      if (detail.text !== undefined) this.text = detail.text;
    }
  }
}
