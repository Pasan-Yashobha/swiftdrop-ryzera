import { HttpErrorResponse } from '@angular/common/http';
import { CHAT_COPY, chatProblem, statusOf } from './chat-error';

const http = (status: number) => new HttpErrorResponse({ status, error: { message: 'raw server text' } });

describe('chatProblem', () => {
  it('asks the person to slow down after too many messages', () => {
    expect(chatProblem(http(429))).toEqual({ kind: 'notice', message: CHAT_COPY.busy });
  });

  it('says the assistant is unavailable for any server failure', () => {
    expect(chatProblem(http(503))).toEqual({ kind: 'notice', message: CHAT_COPY.unavailable });
    expect(chatProblem(http(502))).toEqual({ kind: 'notice', message: CHAT_COPY.unavailable });
  });

  it('points at the connection when the server could not be reached', () => {
    expect(chatProblem(http(0))).toEqual({ kind: 'notice', message: CHAT_COPY.offline });
  });

  it('leaves an expired session to the auth interceptor', () => {
    expect(chatProblem(http(401))).toEqual({ kind: 'signed-out' });
  });

  it('treats a rejected message as too long', () => {
    expect(chatProblem(http(400))).toEqual({ kind: 'too-long' });
  });

  it('falls back to plain copy, never the server text', () => {
    expect(chatProblem(http(404))).toEqual({ kind: 'notice', message: CHAT_COPY.failed });
    expect(chatProblem(new Error('boom'))).toEqual({ kind: 'notice', message: CHAT_COPY.failed });
  });
});

describe('statusOf', () => {
  it('reads the status of any error that carries one', () => {
    expect(statusOf(http(429))).toBe(429);
    expect(statusOf({ status: 503 })).toBe(503);
    expect(statusOf(null)).toBe(-1);
    expect(statusOf('nope')).toBe(-1);
  });
});
