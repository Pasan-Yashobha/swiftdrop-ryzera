import { NotificationChannel, NotificationStatus } from '../../core/models/notification.model';
import { humanize } from '../../shared/util/format';
import { webhookEventLabel } from '../../shared/util/labels';
import { templatePlaceholders } from '../../shared/util/template-placeholders';

/**
 * Plain words for the notification service's codes (event types, channels, outcomes, failure reasons) and what each
 * template may use, so no routing key or enum name reaches the screen.
 */

export interface PlaceholderInfo {
  name: string;
  /** What the placeholder is replaced with. */
  meaning: string;
  /** Example value used in the live preview. */
  sample: string;
}

const PLACEHOLDERS: Readonly<Record<string, PlaceholderInfo>> = {
  recipientName: { name: 'recipientName', meaning: 'Name of the person', sample: 'Nimali Perera' },
  trackingNo: { name: 'trackingNo', meaning: 'Tracking number', sample: 'SD2612051A2B3' },
  trackingLink: {
    name: 'trackingLink',
    meaning: 'Link to the tracking page',
    sample: 'swiftdrop.lk/track/SD2612051A2B3',
  },
  failureReason: { name: 'failureReason', meaning: 'Why the drop-off failed', sample: 'nobody was at home' },
  currency: { name: 'currency', meaning: 'Currency code', sample: 'LKR' },
  totalAmount: { name: 'totalAmount', meaning: 'Amount paid', sample: '1,240.00' },
  businessName: { name: 'businessName', meaning: 'Name of the business', sample: 'Galle Tea House' },
  reason: { name: 'reason', meaning: 'Why the application was declined', sample: 'the registration number is missing' },
  eventType: { name: 'eventType', meaning: 'Name of the webhook event', sample: 'parcel.status.delivered' },
  eventId: { name: 'eventId', meaning: 'Reference of the webhook event', sample: 'e-1042' },
  attempts: { name: 'attempts', meaning: 'Number of tries', sample: '6' },
  lastHttpStatus: { name: 'lastHttpStatus', meaning: 'Last answer code from their server', sample: '503' },
};

interface EventInfo {
  label: string;
  /** When the message is sent, for the template list. */
  description: string;
  /** Placeholders filled in for this event. */
  placeholders: readonly string[];
  /** Placeholders the message must keep, with the reason shown when one is missing. */
  required: Readonly<Record<string, string>>;
}

const PARCEL = ['recipientName', 'trackingNo', 'trackingLink'];
const NEEDS_TRACKING = { trackingNo: 'so the person knows which parcel this is about' };
const NEEDS_BUSINESS = { businessName: 'so the owner knows which business this is about' };

const EVENTS: Readonly<Record<string, EventInfo>> = {
  'parcel.created': {
    label: 'Parcel booked',
    description: 'Sent to the customer as soon as a parcel is booked.',
    placeholders: PARCEL,
    required: NEEDS_TRACKING,
  },
  'parcel.status.picked_up': {
    label: 'Picked up',
    description: 'Sent when the rider collects the parcel.',
    placeholders: PARCEL,
    required: NEEDS_TRACKING,
  },
  'parcel.status.out_for_delivery': {
    label: 'Out for delivery',
    description: 'Sent on the morning the parcel goes out with a rider.',
    placeholders: PARCEL,
    required: NEEDS_TRACKING,
  },
  'parcel.status.delivered': {
    label: 'Delivered',
    description: 'Sent when the rider hands the parcel over.',
    placeholders: PARCEL,
    required: NEEDS_TRACKING,
  },
  'parcel.status.failed': {
    label: 'Delivery failed',
    description: 'Sent when the rider could not complete the drop-off.',
    placeholders: [...PARCEL, 'failureReason'],
    required: NEEDS_TRACKING,
  },
  'parcel.cancelled': {
    label: 'Booking cancelled',
    description: 'Sent when a booking is cancelled.',
    placeholders: PARCEL,
    required: NEEDS_TRACKING,
  },
  'receipt.generated': {
    label: 'Receipt ready',
    description: 'Sent with the PDF receipt once a parcel is paid for.',
    placeholders: ['recipientName', 'trackingNo', 'currency', 'totalAmount'],
    required: NEEDS_TRACKING,
  },
  'merchant.approved': {
    label: 'Business approved',
    description: 'Sent to the owner when a business application is approved.',
    placeholders: ['recipientName', 'businessName'],
    required: NEEDS_BUSINESS,
  },
  'merchant.rejected': {
    label: 'Business application declined',
    description: 'Sent to the owner when a business application is declined.',
    placeholders: ['recipientName', 'businessName', 'reason'],
    required: { ...NEEDS_BUSINESS, reason: 'so the owner knows what to fix' },
  },
  'webhook.delivery.exhausted': {
    label: 'Webhook stopped answering',
    description: "Sent to a business when its server did not accept a status update after every retry.",
    placeholders: ['recipientName', 'eventType', 'eventId', 'attempts', 'lastHttpStatus'],
    required: {},
  },
};

/** The message types offered in the log filter, in reading order. */
export const EVENT_TYPE_OPTIONS: readonly string[] = Object.keys(EVENTS);

/** `parcel.status.out_for_delivery` to `Out for delivery`. */
export function eventLabel(eventType: string | null | undefined): string {
  if (!eventType) {
    return '';
  }
  return EVENTS[eventType]?.label ?? (eventType.startsWith('parcel.') ? webhookEventLabel(eventType) : humanize(eventType));
}

/** When a template's message is sent; empty for an event type the console does not know. */
export function eventDescription(eventType: string): string {
  return EVENTS[eventType]?.description ?? '';
}

/** The placeholders that are filled in for an event type; null when the console does not know the event. */
export function placeholdersFor(eventType: string): PlaceholderInfo[] | null {
  const event = EVENTS[eventType];
  if (!event) {
    return null;
  }
  return event.placeholders.map((name) => PLACEHOLDERS[name]);
}

/** `{{trackingNo}}`, written with code so the braces never meet Angular's template parser. */
export function token(name: string): string {
  return `{{${name}}}`;
}

/**
 * Problems with a template's text, each naming the placeholder: one that is not filled in for this event, or a
 * required one that is missing. Unknown events are not checked.
 */
export function placeholderProblems(eventType: string, subject: string, body: string): string[] {
  const event = EVENTS[eventType];
  if (!event) {
    return [];
  }
  const used = templatePlaceholders(`${subject}\n${body}`);
  const problems = used
    .filter((name) => !event.placeholders.includes(name))
    .map((name) => `${token(name)} is not filled in for this message. Use one of the placeholders listed below.`);
  for (const [name, why] of Object.entries(event.required)) {
    if (!used.includes(name)) {
      problems.push(`Add ${token(name)} ${why}.`);
    }
  }
  return problems;
}

/** The text with every known placeholder replaced by its example value; unknown ones are left as written. */
export function fillSample(text: string): string {
  return text.replace(/\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g, (whole, name: string) => PLACEHOLDERS[name]?.sample ?? whole);
}

const CHANNELS: Readonly<Record<NotificationChannel, string>> = {
  EMAIL: 'Email',
  SMS: 'Text message',
};

/** `SMS` to `Text message`. */
export function channelLabel(channel: string | null | undefined): string {
  return channel ? (CHANNELS[channel as NotificationChannel] ?? humanize(channel)) : '';
}

export type OutcomeTone = 'success' | 'danger' | 'info' | 'warning' | 'neutral';

export interface Outcome {
  label: string;
  tone: OutcomeTone;
  icon: string;
}

const OUTCOMES: Readonly<Record<string, Outcome>> = {
  SENT: { label: 'Sent', tone: 'success', icon: 'circle-check' },
  FAILED: { label: 'Not sent', tone: 'danger', icon: 'circle-x' },
  PENDING: { label: 'Waiting to send', tone: 'info', icon: 'clock' },
  RETRYING: { label: 'Trying again', tone: 'warning', icon: 'repeat' },
  SKIPPED: { label: 'Skipped', tone: 'neutral', icon: 'circle-dot' },
};

/** How a notification's status reads: words, a tone and an icon. */
export function outcomeOf(status: NotificationStatus | string): Outcome {
  return OUTCOMES[status] ?? { label: humanize(status), tone: 'neutral', icon: 'circle-dot' };
}

/** The statuses offered in the log filter, with their words. */
export const STATUS_OPTIONS: readonly { value: NotificationStatus; label: string }[] = [
  { value: 'SENT', label: 'Sent' },
  { value: 'FAILED', label: 'Not sent' },
  { value: 'PENDING', label: 'Waiting to send' },
  { value: 'SKIPPED', label: 'Skipped' },
];

const REASONS: readonly [RegExp, string][] = [
  [/no phone number/i, 'The person has no mobile number on their account, so no text message could be sent.'],
  [/no email address/i, 'The person has no email address on their account.'],
  [/has no (customerId|merchantId)/i, 'The update did not say who should receive this message.'],
  [/merchant has no owner/i, 'The business has no owner account to write to.'],
  [/^SMS provider/i, 'The text message provider could not be reached or did not accept the message.'],
  [/^SMTP/i, 'The email server could not be reached.'],
  [/stored event cannot be read/i, 'The parcel update behind this message could not be read.'],
  [/^template /i, 'The template for this message was removed.'],
  [/does not know this id/i, 'A record this message needs no longer exists.'],
  [/time(d)? ?out/i, 'The provider did not answer in time.'],
  [
    /rejected the request|answered HTTP|is unavailable|empty response/i,
    'Another part of SwiftDrop that this message needs did not answer. Sending again usually works.',
  ],
];

/** Why a message was not sent, in words; empty when there is no reason. */
export function failureReason(lastError: string | null | undefined): string {
  const text = (lastError ?? '').trim();
  if (!text) {
    return '';
  }
  return REASONS.find(([pattern]) => pattern.test(text))?.[1] ?? 'The provider refused the message without a clear reason.';
}
