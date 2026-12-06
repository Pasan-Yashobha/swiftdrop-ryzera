/**
 * What the chat shows when a message could not be answered:
 * - `notice`: an alert with a "Try again" button that resends the same message;
 * - `too-long`: the server refused the message, so it goes back in the box with an inline hint;
 * - `signed-out`: the auth interceptor already refreshes the session or sends the person to sign in, so the chat
 *   only puts the message back in the box.
 * Raw errors, status codes and ids are never shown.
 */
export type ChatProblem =
  | { kind: 'notice'; message: string }
  | { kind: 'too-long' }
  | { kind: 'signed-out' };

export const CHAT_COPY = {
  busy: 'You are sending messages quickly. Wait a few seconds and try again.',
  unavailable: 'The assistant is not available right now. Try again in a minute.',
  offline: 'Could not reach SwiftDrop. Check your connection and try again.',
  failed: 'The assistant could not answer that. Try again.',
} as const;

/** The HTTP status of a failed call (an `HttpErrorResponse` or an app error that carries one); -1 when unknown. */
export function statusOf(error: unknown): number {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : -1;
}

export function chatProblem(error: unknown): ChatProblem {
  const status = statusOf(error);
  if (status === 401) {
    return { kind: 'signed-out' };
  }
  if (status === 400) {
    return { kind: 'too-long' };
  }
  if (status === 429) {
    return { kind: 'notice', message: CHAT_COPY.busy };
  }
  if (status === 0) {
    return { kind: 'notice', message: CHAT_COPY.offline };
  }
  if (status >= 500) {
    return { kind: 'notice', message: CHAT_COPY.unavailable };
  }
  return { kind: 'notice', message: CHAT_COPY.failed };
}
