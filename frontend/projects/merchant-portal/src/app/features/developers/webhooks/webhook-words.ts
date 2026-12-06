import { WEBHOOK_EVENT_TYPES, WebhookTestResult } from '../../../core/models/webhook.model';

/**
 * Plain words for what the webhook API returns: event types, delivery outcomes and the short technical reasons
 * the services record ("timeout", "HTTP 500", "TLS handshake failed").
 */

export interface EventPresentation {
  title: string;
  text: string;
}

export const EVENT_PRESENTATIONS: Readonly<
  Record<(typeof WEBHOOK_EVENT_TYPES)[number], EventPresentation>
> = {
  'parcel.created': {
    title: 'Order booked',
    text: 'A new order is accepted and gets its tracking number.',
  },
  'parcel.status.picked_up': { title: 'Picked up', text: 'The rider has collected the parcel.' },
  'parcel.status.in_transit': {
    title: 'In transit',
    text: 'The parcel is on its way to the delivery city.',
  },
  'parcel.status.out_for_delivery': {
    title: 'Out for delivery',
    text: 'The rider is taking the parcel to the recipient.',
  },
  'parcel.status.delivered': { title: 'Delivered', text: 'The recipient has the parcel.' },
  'parcel.status.failed': {
    title: 'Delivery failed',
    text: 'A delivery attempt did not work. The event says why.',
  },
  'parcel.status.rescheduled': {
    title: 'Rescheduled',
    text: 'Another delivery attempt is planned.',
  },
  'parcel.status.returned': {
    title: 'Returned',
    text: 'The parcel is going back to the sender.',
  },
  'parcel.cancelled': { title: 'Cancelled', text: 'The order was cancelled before delivery.' },
};

/** The event type in words: "Delivered", "Test event"; unknown types become sentence case. */
export function eventTitle(type: string): string {
  if (type === 'webhook.test') {
    return 'Test event';
  }
  const known = (EVENT_PRESENTATIONS as Readonly<Record<string, EventPresentation>>)[type];
  if (known) {
    return known.title;
  }
  const words = type.replace(/^parcel\.(status\.)?/, '').replace(/[._]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** `480 ms` below a second, `5 seconds` or `1.2 seconds` above. */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) {
    return '';
  }
  if (ms < 1000) {
    return `${Math.round(ms)} ms`;
  }
  const seconds = Math.round(ms / 100) / 10;
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
}

/** True for text that already reads as a sentence, so it can be shown as it is. */
function isSentence(text: string): boolean {
  return /^[A-Z].*[.!?]$/.test(text.trim());
}

/** Why a test event did not arrive, as a sentence that says what to check. */
export function explainTestFailure(error: string | null, httpStatus: number | null): string {
  const reason = (error ?? '').trim();
  const lower = reason.toLowerCase();
  if (lower.includes('redirect')) {
    return 'Your endpoint answered with a redirect, which we do not follow. Enter the final address instead.';
  }
  if (httpStatus !== null || lower.startsWith('unexpected status') || /^http \d{3}$/.test(lower)) {
    return isSentence(reason)
      ? reason
      : 'Your endpoint answered, but not with a 2xx status. Answer with 200 once you have accepted the event.';
  }
  switch (lower) {
    case 'timeout':
      return 'Your endpoint did not answer within 5 seconds. Answer first, then do any slow work.';
    case 'tls handshake failed':
      return 'The secure connection failed. Check that your endpoint has a valid HTTPS certificate.';
    case 'connection failed':
      return 'We could not connect to your endpoint. Check the address and that your server accepts requests from the internet.';
    case 'url rejected':
    case 'invalid webhook url':
    case 'destination not allowed':
      return 'This address is not allowed. Use a public https:// address on your own server.';
    case 'interrupted':
      return 'The test was interrupted before it finished. Send it again.';
    default:
      return isSentence(reason) ? reason : 'The test event could not be delivered.';
  }
}

export interface TestOutcome {
  delivered: boolean;
  /** "Delivered" or "Not delivered after 480 ms". */
  headline: string;
  /** HTTP status of the answer, for a `data-technical` element; null when there was no answer. */
  httpStatus: number | null;
  duration: string;
  /** What to do about a failure; null when delivered. */
  advice: string | null;
}

export function describeTestResult(result: WebhookTestResult): TestOutcome {
  const duration = formatDuration(result.durationMs);
  return result.delivered
    ? { delivered: true, headline: 'Delivered', httpStatus: result.httpStatus, duration, advice: null }
    : {
        delivered: false,
        headline: `Not delivered after ${duration}`,
        httpStatus: result.httpStatus,
        duration,
        advice: explainTestFailure(result.error, result.httpStatus),
      };
}

export interface LastTest {
  delivered: boolean;
  /** For example "Delivered" or "Not delivered". */
  label: string;
  /** The recorded answer, for example "200 OK in 120 ms", shown in a `data-technical` element. */
  answer: string | null;
  /** The reason a failed test did not arrive, in words. */
  advice: string | null;
}

/**
 * The stored summary of the last test: `200 OK in 120 ms` when an answer came back (delivered when 2xx), or
 * `failed: timeout` when none did.
 */
export function describeLastTest(status: string | null): LastTest | null {
  const text = (status ?? '').trim();
  if (text === '') {
    return null;
  }
  const failed = /^failed:\s*(.*)$/i.exec(text);
  if (failed) {
    return {
      delivered: false,
      label: 'Not delivered',
      answer: null,
      advice: explainTestFailure(failed[1], null),
    };
  }
  const code = /^(\d{3})\b/.exec(text);
  if (code) {
    const status = Number(code[1]);
    const delivered = status >= 200 && status < 300;
    return {
      delivered,
      label: delivered ? 'Delivered' : 'Not delivered',
      answer: text,
      advice: delivered ? null : explainTestFailure(null, status),
    };
  }
  return { delivered: false, label: 'Not delivered', answer: null, advice: explainTestFailure(text, null) };
}

export type DeliveryTone = 'success' | 'warning' | 'danger' | 'neutral';

export interface DeliveryOutcome {
  label: string;
  tone: DeliveryTone;
  /** A small symbol, so the outcome never depends on colour alone. */
  symbol: string;
}

const OUTCOMES: Readonly<Record<string, DeliveryOutcome>> = {
  DELIVERED: { label: 'Delivered', tone: 'success', symbol: '✓' },
  FAILED: { label: 'Failed', tone: 'danger', symbol: '✕' },
  RETRYING: { label: 'Retrying', tone: 'warning', symbol: '!' },
  PENDING: { label: 'Waiting to send', tone: 'neutral', symbol: '–' },
};

export function deliveryOutcome(status: string): DeliveryOutcome {
  const known = OUTCOMES[status];
  if (known) {
    return known;
  }
  const words = status.toLowerCase().replace(/_+/g, ' ');
  return { label: words.charAt(0).toUpperCase() + words.slice(1), tone: 'neutral', symbol: '–' };
}

/** Why one delivery in the log did not arrive, in a short sentence; null when there is nothing to explain. */
export function explainDeliveryError(error: string | null): string | null {
  const reason = (error ?? '').trim();
  if (reason === '') {
    return null;
  }
  const lower = reason.toLowerCase();
  if (lower.includes('redirect')) {
    return 'Your endpoint answered with a redirect.';
  }
  if (/^http \d{3}$/.test(lower)) {
    return 'Your endpoint did not answer with a 2xx status.';
  }
  switch (lower) {
    case 'timeout':
      return 'No answer within 5 seconds.';
    case 'connection failed':
      return 'We could not connect to your endpoint.';
    case 'tls handshake failed':
      return 'The secure connection failed.';
    case 'invalid webhook url':
    case 'url rejected':
      return 'The webhook address is not valid.';
    case 'destination not allowed':
      return 'The address points to a network we do not send to.';
    default:
      return isSentence(reason) ? reason : 'The event could not be delivered.';
  }
}
