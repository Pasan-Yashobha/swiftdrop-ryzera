import { plainText } from './plain-text';

describe('plainText', () => {
  it('removes bold and italic markers', () => {
    expect(plainText('Your parcel is **Out for delivery**.\n\n*(Note: sample data.)*')).toBe(
      'Your parcel is Out for delivery.\n\n(Note: sample data.)',
    );
  });

  it('turns Markdown bullets into plain bullets and keeps the line breaks', () => {
    expect(plainText('Recent parcels:\n* SD-1 delivered\n- SD-2 in transit')).toBe(
      'Recent parcels:\n• SD-1 delivered\n• SD-2 in transit',
    );
  });

  it('removes headings, quotes, links and code marks', () => {
    expect(plainText('## Fees\n> Use `SAVE10` on the [booking page](/book)')).toBe(
      'Fees\nUse SAVE10 on the booking page',
    );
  });

  it('collapses runs of blank lines and trims the ends', () => {
    expect(plainText('\r\nFirst line\r\n\r\n\r\n\r\nSecond line\n\n')).toBe('First line\n\nSecond line');
  });

  it('leaves arithmetic and numbered steps alone', () => {
    expect(plainText('2 * 3 = 6 LKR\n1. Book\n2. Hand over')).toBe('2 * 3 = 6 LKR\n1. Book\n2. Hand over');
  });
});
