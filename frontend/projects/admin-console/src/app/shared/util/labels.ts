import { humanize } from './format';

/**
 * Plain words for the codes the services send (roles, audit actions, webhook events, platform parts), so no enum
 * name or routing key ever reaches the screen. Unknown codes fall back to a humanised version of the code.
 */

const ROLE_LABELS: Readonly<Record<string, string>> = {
  CUSTOMER: 'Customer',
  MERCHANT: 'Merchant',
  COURIER: 'Courier',
  DISPATCHER: 'Dispatcher',
  ADMIN: 'Administrator',
};

/** `ADMIN` to `Administrator`. */
export function roleLabel(role: string | null | undefined): string {
  return role ? (ROLE_LABELS[role] ?? humanize(role)) : '';
}

const AUDIT_ACTIONS: Readonly<Record<string, string>> = {
  USER_REGISTERED: 'Account created',
  USER_ROLE_CHANGED: 'Role changed',
  USER_LOCKED: 'Account locked after wrong passwords',
  USER_UNLOCKED: 'Account unlocked',
  USER_PASSWORD_CHANGED: 'Password changed',
  USER_PASSWORD_RESET: 'Password reset',
  USER_DELETED: 'Account deleted',
  MERCHANT_REGISTERED: 'Merchant applied',
  MERCHANT_APPROVED: 'Merchant approved',
  MERCHANT_REJECTED: 'Merchant rejected',
  MERCHANT_SUSPENDED: 'Merchant suspended',
  MERCHANT_REINSTATED: 'Merchant reinstated',
  MERCHANT_APIKEY_ROTATED: 'Merchant API key replaced',
  MERCHANT_API_KEY_ROTATED: 'Merchant API key replaced',
  PARCEL_ASSIGNED: 'Rider assigned to a parcel',
  WEBHOOK_DELIVERY_EXHAUSTED: 'Webhook gave up after every retry',
  WEBHOOK_DELIVERY_REPLAYED: 'Webhook sent again',
};

/** The audit actions offered in the filter, in a sensible reading order. */
export const AUDIT_ACTION_OPTIONS: readonly string[] = [
  'USER_REGISTERED',
  'USER_ROLE_CHANGED',
  'USER_LOCKED',
  'USER_UNLOCKED',
  'USER_PASSWORD_CHANGED',
  'USER_PASSWORD_RESET',
  'USER_DELETED',
  'MERCHANT_REGISTERED',
  'MERCHANT_APPROVED',
  'MERCHANT_REJECTED',
  'MERCHANT_SUSPENDED',
  'MERCHANT_REINSTATED',
  'MERCHANT_APIKEY_ROTATED',
  'PARCEL_ASSIGNED',
  'WEBHOOK_DELIVERY_EXHAUSTED',
  'WEBHOOK_DELIVERY_REPLAYED',
];

/** `MERCHANT_APPROVED` to `Merchant approved`. */
export function auditActionLabel(action: string | null | undefined): string {
  return action ? (AUDIT_ACTIONS[action] ?? humanize(action)) : '';
}

const ENTITY_TYPES: Readonly<Record<string, string>> = {
  USER: 'Account',
  MERCHANT: 'Merchant',
  PARCEL: 'Parcel',
  WEBHOOK: 'Webhook delivery',
  ADMIN: 'Console setting',
};

/** `USER` to `Account`. */
export function entityTypeLabel(type: string | null | undefined): string {
  return type ? (ENTITY_TYPES[type] ?? humanize(type)) : '';
}

const WEBHOOK_EVENTS: Readonly<Record<string, string>> = {
  'parcel.created': 'Parcel booked',
  'parcel.assigned': 'Rider assigned',
  'parcel.cancelled': 'Booking cancelled',
  'parcel.status.created': 'Parcel booked',
  'parcel.status.assigned': 'Rider assigned',
  'parcel.status.picked_up': 'Picked up',
  'parcel.status.in_transit': 'In transit',
  'parcel.status.out_for_delivery': 'Out for delivery',
  'parcel.status.delivered': 'Delivered',
  'parcel.status.failed': 'Delivery failed',
  'parcel.status.rescheduled': 'Rescheduled',
  'parcel.status.returned': 'Returned',
  'parcel.status.cancelled': 'Booking cancelled',
  'invoice.generated': 'Invoice ready',
  'webhook.test': 'Test event',
};

/** The webhook events offered in the filter. */
export const WEBHOOK_EVENT_OPTIONS: readonly string[] = [
  'parcel.created',
  'parcel.assigned',
  'parcel.status.picked_up',
  'parcel.status.in_transit',
  'parcel.status.out_for_delivery',
  'parcel.status.delivered',
  'parcel.status.failed',
  'parcel.status.rescheduled',
  'parcel.status.returned',
  'parcel.cancelled',
  'invoice.generated',
  'webhook.test',
];

/** `parcel.status.out_for_delivery` to `Out for delivery`. */
export function webhookEventLabel(eventType: string | null | undefined): string {
  if (!eventType) {
    return '';
  }
  const known = WEBHOOK_EVENTS[eventType];
  if (known) {
    return known;
  }
  const parts = eventType.split('.');
  return humanize(parts.length > 2 ? parts.slice(2).join(' ') : parts.join(' '));
}

/** What the receiving server answered, in words: `Accepted (200)`, `Server error (503)`, `No answer yet`. */
export function httpResponseLabel(status: number | null | undefined): string {
  if (status === null || status === undefined || status === 0) {
    return 'No answer yet';
  }
  let words: string;
  if (status >= 200 && status < 300) {
    words = 'Accepted';
  } else if (status >= 300 && status < 400) {
    words = 'Redirected';
  } else if (status === 401 || status === 403) {
    words = 'Refused, not allowed';
  } else if (status === 404 || status === 410) {
    words = 'Address not found';
  } else if (status === 408) {
    words = 'Timed out';
  } else if (status === 429) {
    words = 'Too many requests';
  } else if (status >= 400 && status < 500) {
    words = 'Refused';
  } else if (status >= 500) {
    words = 'Server error';
  } else {
    words = 'Unexpected answer';
  }
  return `${words} (${status})`;
}

export interface PlatformPart {
  name: string;
  /** What people notice when this part stops. */
  role: string;
}

const PLATFORM_PARTS: Readonly<Record<string, PlatformPart>> = {
  identity: { name: 'Sign-in and accounts', role: 'Everyone signs in and creates accounts here.' },
  parcel: { name: 'Bookings', role: 'Customers and businesses book parcels.' },
  pricing: { name: 'Prices and promo codes', role: 'Quotes, rate cards and discounts.' },
  dispatch: { name: 'Dispatch', role: 'Assigns parcels to riders.' },
  courier: { name: 'Riders', role: 'Rider profiles, shifts and delivery updates.' },
  tracking: { name: 'Live tracking', role: 'The parcel position people follow.' },
  merchant: { name: 'Business accounts', role: 'Merchant applications, API keys and orders.' },
  webhook: { name: 'Webhooks to businesses', role: 'Status updates sent to merchant systems.' },
  notification: { name: 'Emails and text messages', role: 'Booking, delivery and account messages.' },
  document: { name: 'Receipts and invoices', role: 'PDF receipts and monthly invoices.' },
  reporting: { name: 'Reports', role: 'Figures on the reports page.' },
  audit: { name: 'Audit log', role: 'The record of admin and security actions.' },
  assistant: { name: 'Help assistant', role: 'Answers questions in the apps.' },
};

/** `identity` to `Sign-in and accounts`, with a one-line description of what it does. */
export function platformPart(service: string): PlatformPart {
  return PLATFORM_PARTS[service] ?? { name: humanize(service), role: '' };
}
