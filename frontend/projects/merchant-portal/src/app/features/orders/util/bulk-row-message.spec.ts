import { describeRowError } from './bulk-row-message';

describe('describeRowError', () => {
  it('names a template column in words and keeps the column for reference', () => {
    expect(describeRowError('dropoffCity: must not be blank')).toEqual({
      column: 'dropoffCity',
      text: 'Drop-off city must not be blank.',
    });
    expect(describeRowError('size: must be SMALL, MEDIUM or LARGE').text).toBe(
      'Size must be SMALL, MEDIUM or LARGE.',
    );
  });

  it('leaves messages that name no known column as a sentence', () => {
    expect(describeRowError('The row has 3 columns but 13 are expected')).toEqual({
      column: null,
      text: 'The row has 3 columns but 13 are expected.',
    });
    expect(describeRowError('somethingOdd: is wrong').column).toBeNull();
    expect(describeRowError('Already a sentence.').text).toBe('Already a sentence.');
  });
});
