/**
 * Presentation helpers: how dates, references and names read on screen (DESIGN.md section 2).
 * Dates use the browser's time zone and a fixed English format, `5 Dec 2026, 2:40 pm`.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toDate(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `2:40 pm`. Empty text for a missing or unreadable value. */
export function formatTime(value: string | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) {
    return '';
  }
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'am' : 'pm'}`;
}

/** `5 Dec 2026`. Empty text for a missing or unreadable value. */
export function formatDate(value: string | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) {
    return '';
  }
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** `5 Dec 2026, 2:40 pm`. Empty text for a missing or unreadable value. */
export function formatDateTime(value: string | Date | null | undefined): string {
  const date = toDate(value);
  return date ? `${formatDate(date)}, ${formatTime(date)}` : '';
}

/** The first 8 characters of an id, enough to recognise a record when talking to support. */
export function shortRef(id: string | null | undefined): string {
  return (id ?? '').trim().slice(0, 8);
}

/** `OUT_OF_SERVICE` or `out-of-service` to `Out of service`. */
export function humanize(code: string | null | undefined): string {
  const words = (code ?? '')
    .replace(/[_.\-\s]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
}

/** Up to two initials for an avatar: `Nimali Perera` to `NP`. A bracketed note is left out: `Apex Goods (Merchant)` to `AG`. */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

/** `1 record`, `12 records`. */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

/** A Sri Lankan mobile number as people write it: `+94771234567` to `077 123 4567`. Other numbers are kept. */
export function formatPhone(phone: string | null | undefined): string {
  const raw = (phone ?? '').trim();
  const digits = raw.replace(/[\s-]/g, '');
  const local = /^\+94(\d{9})$/.exec(digits)?.[1] ?? /^0(\d{9})$/.exec(digits)?.[1];
  return local ? `0${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5)}` : raw;
}
