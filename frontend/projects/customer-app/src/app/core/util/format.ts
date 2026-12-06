import { HttpErrorResponse } from '@angular/common/http';

/**
 * Presentation helpers: how statuses, money, dates, weights and phone numbers read on screen.
 * People see `Booked`, `LKR 1,240.00`, `5 Dec 2026, 2:40 pm`, `1.5 kg` and `077 123 4567`, never enum names or ISO strings.
 */

const STATUS_LABELS: Readonly<Record<string, string>> = {
  CREATED: 'Booked',
  ASSIGNED: 'Rider assigned',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED: 'Delivery failed',
  RESCHEDULED: 'Rescheduled',
  RETURNED: 'Returned',
  CANCELLED: 'Cancelled',
};

/** Every status in the order a person meets them, for filters. */
export const STATUS_ORDER: readonly string[] = [
  'CREATED',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RESCHEDULED',
  'FAILED',
  'RETURNED',
  'CANCELLED',
];

/** `IN_TRANSIT` becomes `In transit`. Unknown values are turned into plain sentence case. */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return '';
  const known = STATUS_LABELS[status.toUpperCase()];
  if (known) return known;
  const words = status.toLowerCase().split(/[_\s.]+/).filter(Boolean).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The badge modifier for a status (`badge--in_transit`); statuses without their own colour use a tone. */
export function statusBadgeClass(status: string | null | undefined): string {
  const s = (status ?? '').toUpperCase();
  switch (s) {
    case 'CREATED':
    case 'ASSIGNED':
    case 'PICKED_UP':
    case 'IN_TRANSIT':
    case 'OUT_FOR_DELIVERY':
    case 'DELIVERED':
    case 'CANCELLED':
    case 'FAILED':
    case 'RETURNED':
      return 'badge--' + s.toLowerCase();
    case 'RESCHEDULED':
      return 'badge--warning';
    default:
      return 'badge--neutral';
  }
}

/** The stages of the progress bar shown for a delivery that is on its way. */
export const PROGRESS_STAGES: readonly string[] = ['Booked', 'Picked up', 'In transit', 'Out for delivery', 'Delivered'];

/**
 * Where a status sits on PROGRESS_STAGES (0 to 4), or null for a delivery that left the normal path
 * (cancelled or returned), which shows no progress bar.
 */
export function progressIndex(status: string | null | undefined): number | null {
  switch ((status ?? '').toUpperCase()) {
    case 'CREATED':
    case 'ASSIGNED':
      return 0;
    case 'PICKED_UP':
      return 1;
    case 'IN_TRANSIT':
    case 'RESCHEDULED':
      return 2;
    case 'OUT_FOR_DELIVERY':
    case 'FAILED':
      return 3;
    case 'DELIVERED':
      return 4;
    default:
      return null;
  }
}

/** A delivery that has not reached an end state yet. */
export function isActiveStatus(status: string | null | undefined): boolean {
  const s = (status ?? '').toUpperCase();
  return !!s && s !== 'DELIVERED' && s !== 'CANCELLED' && s !== 'RETURNED';
}

const moneyFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `LKR 1,240.00`. */
export function formatMoney(amount: number | null | undefined, currency: string | null | undefined = 'LKR'): string {
  const value = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  return `${currency || 'LKR'} ${moneyFormat.format(value)}`;
}

/** `1,240.00`, for table cells whose header already names the currency. */
export function formatAmount(amount: number | null | undefined): string {
  const value = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  return moneyFormat.format(value);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** `2:40 pm` in the viewer's time zone. */
export function formatTime(value: string | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return '';
  const h = d.getHours();
  const m = d.getMinutes().toString().padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

/** `5 Dec 2026`. */
export function formatDate(value: string | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** `5 Dec 2026, 2:40 pm`. */
export function formatDateTime(value: string | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return '';
  return `${formatDate(d)}, ${formatTime(d)}`;
}

/** `1.5 kg`, `2 kg`, `0.25 kg`. */
export function formatWeight(kg: number | null | undefined): string {
  if (typeof kg !== 'number' || !Number.isFinite(kg)) return '';
  return `${Number(kg.toFixed(2))} kg`;
}

const SIZE_LABELS: Readonly<Record<string, string>> = { SMALL: 'Small', MEDIUM: 'Medium', LARGE: 'Large' };
const SERVICE_LABELS: Readonly<Record<string, string>> = { STANDARD: 'Standard', EXPRESS: 'Express' };

export function sizeLabel(size: string | null | undefined): string {
  return SIZE_LABELS[(size ?? '').toUpperCase()] ?? statusLabel(size);
}

export function deliveryTypeLabel(type: string | null | undefined): string {
  return SERVICE_LABELS[(type ?? '').toUpperCase()] ?? statusLabel(type);
}

/** Who made a change in a delivery's history, in plain words. */
export function actorLabel(role: string | null | undefined): string {
  switch ((role ?? '').toUpperCase()) {
    case 'CUSTOMER':
      return 'You';
    case 'COURIER':
      return 'Rider';
    case 'ADMIN':
    case 'DISPATCHER':
      return 'SwiftDrop';
    case 'MERCHANT':
      return 'Sender';
    default:
      return '';
  }
}

/** The first 8 characters of an internal id, for the Technical details disclosure. */
export function shortRef(id: string | null | undefined): string {
  return (id ?? '').replace(/-/g, '').slice(0, 8);
}

/** `Nimali` from `Nimali Perera`. */
export function firstName(fullName: string | null | undefined): string {
  return (fullName ?? '').trim().split(/\s+/)[0] ?? '';
}

/** Two initials for an avatar. */
export function initials(fullName: string | null | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

/** Removes spaces, dashes and brackets people type in phone numbers. */
export function compactPhone(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/[\s\-()]/g, '');
}

/** `+94771234567` or `0771234567` reads as `077 123 4567`; anything else is shown as stored. */
export function formatPhone(raw: string | null | undefined): string {
  const p = compactPhone(raw);
  let local: string | null = null;
  if (/^\+94\d{9}$/.test(p)) local = '0' + p.slice(3);
  else if (/^94\d{9}$/.test(p)) local = '0' + p.slice(2);
  else if (/^0\d{9}$/.test(p)) local = p;
  if (!local) return (raw ?? '').trim();
  return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}

/** Text that must never reach a person: ids, ports, hosts, enum names, ISO timestamps, stack traces. */
const INTERNAL_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|:\d{4}\b|localhost|Member \d|[A-Z]+_[A-Z_]+|\b[A-Z]{5,}\b|\d{4}-\d{2}-\d{2}T|Exception|https?:\/\//;

/**
 * The server's own message when it is a short plain sentence meant for people; otherwise the fallback.
 * Keeps ids, enum names and technical errors off the screen.
 */
export function friendlyError(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const msg: unknown = err.error?.message;
    if (typeof msg === 'string') {
      const text = msg.trim();
      if (text && text.length <= 200 && text !== 'Validation failed' && !INTERNAL_TEXT.test(text)) {
        return text;
      }
    }
  }
  return fallback;
}
