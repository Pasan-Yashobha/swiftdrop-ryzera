import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { formatDate } from '../../shared/util/format';

/**
 * Group validator for an effective period: `validTo` is exclusive and optional (open-ended),
 * so when present it must be after `validFrom`. ISO dates (yyyy-mm-dd) compare correctly as text.
 */
export const endAfterStart: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const from = group.get('validFrom')?.value as string | null | undefined;
  const to = group.get('validTo')?.value as string | null | undefined;
  return from && to && to <= from ? { endBeforeStart: true } : null;
};

/** Today in the browser's time zone, as yyyy-mm-dd. */
export function today(): string {
  return isoDay(new Date());
}

/** A local date as yyyy-mm-dd (the value of a date input). */
export function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * A calendar day (`2026-12-05`) as people read it, `5 Dec 2026`. Read as a local date, so the day never shifts
 * with the time zone. Empty text for a blank or unreadable value.
 */
export function formatDay(value: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) {
    return '';
  }
  return formatDate(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

/** The day before a calendar day (`2027-01-01` to `2026-12-31`): the last day of a period whose end is exclusive. */
export function dayBefore(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return '';
  }
  return isoDay(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 1));
}

/** The fix-it message for an end date on or before the start date. */
export function endBeforeStartMessage(from: string | null | undefined): string {
  const start = formatDay(from);
  return start
    ? `Choose an end date after ${start}, or leave it empty for no end date.`
    : 'Choose an end date after the start date, or leave it empty for no end date.';
}
