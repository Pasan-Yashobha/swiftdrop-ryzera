import { UserRole } from '../../core/models/auth.model';

/**
 * Presentation helpers: turn API values into the words and formats people read
 * (`Administrator`, `5 Dec 2026, 2:40 pm`, `1.5 kg`, `RCP-65989125`). Dates are shown in Sri Lanka time.
 */

const ROLE_LABELS: Readonly<Record<UserRole, string>> = {
  CUSTOMER: 'Customer',
  MERCHANT: 'Merchant',
  COURIER: 'Courier',
  DISPATCHER: 'Dispatcher',
  ADMIN: 'Administrator',
};

/** The role in plain words. */
export function roleLabel(role: UserRole | null | undefined): string {
  return role ? ROLE_LABELS[role] : '';
}

/** The first name to greet someone with: "Nimali Perera" -> "Nimali". Bracketed notes are dropped. */
export function firstName(fullName: string | null | undefined): string {
  const clean = (fullName ?? '').replace(/\(.*?\)/g, ' ').trim();
  return clean.split(/\s+/)[0] ?? '';
}

/** Initials for an avatar: "Nimali Perera" -> "NP". */
export function initials(fullName: string | null | undefined): string {
  const words = (fullName ?? '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * A reference people can read: any UUID inside the value is cut to its first 8 characters, in capitals.
 * "RCP-65989125-5562-4f10-9943-e2b83b4a9a66" -> "RCP-65989125". Other values are returned unchanged.
 */
export function shortRef(value: string | null | undefined): string {
  return (value ?? '').replace(UUID, (uuid) => uuid.slice(0, 8).toUpperCase());
}

const TIME_ZONE = 'Asia/Colombo';
const PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

interface DateParts {
  day: string;
  month: string;
  year: string;
  time: string;
}

function parts(value: string | Date): DateParts | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const map: Record<string, string> = {};
  for (const part of PARTS.formatToParts(date)) {
    map[part.type] = part.value;
  }
  const period = (map['dayPeriod'] ?? '').toLowerCase().replace(/\./g, '');
  return {
    day: map['day'],
    month: map['month'].replace('.', ''),
    year: map['year'],
    time: `${map['hour']}:${map['minute']} ${period}`.trim(),
  };
}

export type WhenFormat = 'datetime' | 'date' | 'time';

/** `5 Dec 2026, 2:40 pm` (datetime), `5 Dec 2026` (date) or `2:40 pm` (time). Empty for missing or bad values. */
export function formatWhen(value: string | Date | null | undefined, format: WhenFormat = 'datetime'): string {
  if (!value) {
    return '';
  }
  const p = parts(value);
  if (!p) {
    return '';
  }
  const date = `${p.day} ${p.month} ${p.year}`;
  switch (format) {
    case 'date':
      return date;
    case 'time':
      return p.time;
    default:
      return `${date}, ${p.time}`;
  }
}

/** `1.5 kg`, `2 kg`, `0.25 kg`. */
export function formatWeight(kg: number | null | undefined): string {
  if (kg === null || kg === undefined || Number.isNaN(kg)) {
    return '';
  }
  return `${Math.round(kg * 1000) / 1000} kg`;
}

/** Sentence case for an enum-like value: "OUT_FOR_DELIVERY" -> "Out for delivery". */
export function humanize(value: string | null | undefined): string {
  const words = (value ?? '').toLowerCase().replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A form field name in words: "contactEmail" or "dropoff.city" -> "Contact email" / "Dropoff city". */
export function fieldLabel(field: string | null | undefined): string {
  const spaced = (field ?? '')
    .replace(/\./g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ');
  return humanize(spaced);
}
