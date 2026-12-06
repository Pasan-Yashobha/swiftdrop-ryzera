import { FormControl, FormGroup } from '@angular/forms';
import { dayBefore, endAfterStart, endBeforeStartMessage, formatDay, isoDay, today } from './date-range';

describe('endAfterStart', () => {
  const period = (validFrom: string, validTo: string) =>
    new FormGroup(
      { validFrom: new FormControl(validFrom), validTo: new FormControl(validTo) },
      { validators: endAfterStart },
    );

  it('accepts an open-ended period', () => {
    expect(period('2026-11-01', '').valid).toBeTrue();
  });

  it('accepts an end after the start', () => {
    expect(period('2026-11-01', '2026-12-01').valid).toBeTrue();
  });

  it('rejects an end on or before the start, because the end is exclusive', () => {
    expect(period('2026-11-01', '2026-11-01').hasError('endBeforeStart')).toBeTrue();
    expect(period('2026-11-01', '2026-10-31').hasError('endBeforeStart')).toBeTrue();
  });

  it('formats today as yyyy-mm-dd', () => {
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(isoDay(new Date(2026, 0, 9))).toBe('2026-01-09');
  });
});

describe('formatDay', () => {
  it('reads a calendar day without shifting it', () => {
    expect(formatDay('2026-12-05')).toBe('5 Dec 2026');
    expect(formatDay('2027-01-01')).toBe('1 Jan 2027');
  });

  it('gives empty text for blank or unreadable values', () => {
    expect(formatDay('')).toBe('');
    expect(formatDay(null)).toBe('');
    expect(formatDay('soon')).toBe('');
  });
});

describe('dayBefore', () => {
  it('finds the last day of a period whose end is exclusive, across months and years', () => {
    expect(dayBefore('2027-01-01')).toBe('2026-12-31');
    expect(dayBefore('2026-03-01')).toBe('2026-02-28');
    expect(dayBefore('nope')).toBe('');
  });
});

describe('endBeforeStartMessage', () => {
  it('names the start date so the fix is obvious', () => {
    expect(endBeforeStartMessage('2026-12-05')).toBe(
      'Choose an end date after 5 Dec 2026, or leave it empty for no end date.',
    );
  });

  it('still explains the rule without a start date', () => {
    expect(endBeforeStartMessage('')).toContain('after the start date');
  });
});
