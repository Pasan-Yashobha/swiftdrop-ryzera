import { formatDate, shortRef } from '../../shared/util/format';

const UUID_NUMBER = /^([A-Za-z]+)-([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A document number people can read and say: `RCP-65989125-5562-...` becomes `RCP-65989125`. Numbers that are not
 * built from an id (`INV-2026-000001`) are kept as they are. The full number stays in Technical details.
 */
export function documentNumber(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  const match = UUID_NUMBER.exec(raw);
  return match ? `${match[1].toUpperCase()}-${shortRef(match[2]).toUpperCase()}` : raw;
}

/** `1 Oct 2026 to 31 Oct 2026` for a billing period given as calendar days (both days included). */
export function periodLabel(start: string, end: string): string {
  const from = calendarDay(start);
  const to = calendarDay(end);
  if (!from || !to) {
    return '';
  }
  return `${formatDate(from)} to ${formatDate(to)}`;
}

/** A calendar day (`2026-10-31`) as a local date, so it never shifts with the time zone. */
export function calendarDay(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/** Lower-case text with spaces and dashes removed, so `rcp 6598`, `RCP-6598` and `SD2603 13` all match. */
export function searchKey(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().replace(/[\s-]+/g, '');
}

/** The message for a PDF that could not be downloaded, in words. */
export function downloadFailedMessage(kind: 'receipt' | 'invoice', number: string, status: number): string {
  if (status === 404) {
    return `The PDF for ${kind} ${number} is not ready yet. Try again in a minute.`;
  }
  if (status === 0) {
    return `We could not download ${kind} ${number}. Check your connection and try again.`;
  }
  return `We could not download ${kind} ${number}. Try again in a moment.`;
}
