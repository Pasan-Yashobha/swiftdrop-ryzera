import {
  calendarDay,
  documentNumber,
  downloadFailedMessage,
  periodLabel,
  searchKey,
} from './document-format';

describe('document-format', () => {
  it('shortens a document number built from an id', () => {
    expect(documentNumber('RCP-65989125-5562-4f10-9943-e2b83b4a9a66')).toBe('RCP-65989125');
    expect(documentNumber('inv-abe73508-f2cb-45d7-9a8f-d6202fab9ec8')).toBe('INV-ABE73508');
  });

  it('keeps other document numbers as they are', () => {
    expect(documentNumber('INV-2026-000001')).toBe('INV-2026-000001');
    expect(documentNumber(null)).toBe('');
  });

  it('words a billing period without shifting the days', () => {
    expect(periodLabel('2026-10-01', '2026-10-31')).toBe('1 Oct 2026 to 31 Oct 2026');
    expect(periodLabel('', '2026-10-31')).toBe('');
    expect(calendarDay('2026-12-05')?.getDate()).toBe(5);
  });

  it('matches searches however people type the number', () => {
    expect(searchKey('RCP-6598 9125')).toBe('rcp65989125');
  });

  it('explains a failed download in words', () => {
    expect(downloadFailedMessage('receipt', 'RCP-65989125', 404)).toBe(
      'The PDF for receipt RCP-65989125 is not ready yet. Try again in a minute.',
    );
    expect(downloadFailedMessage('invoice', 'INV-1', 0)).toContain('Check your connection');
    expect(downloadFailedMessage('invoice', 'INV-1', 503)).toBe(
      'We could not download invoice INV-1. Try again in a moment.',
    );
  });
});
