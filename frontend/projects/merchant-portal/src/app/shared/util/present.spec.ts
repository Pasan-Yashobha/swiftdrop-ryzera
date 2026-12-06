import { WhenPipe } from '../pipes/when.pipe';
import {
  fieldLabel,
  firstName,
  formatWeight,
  formatWhen,
  humanize,
  initials,
  roleLabel,
  shortRef,
} from './present';

describe('presentation helpers', () => {
  it('names every role in plain words', () => {
    expect(roleLabel('CUSTOMER')).toBe('Customer');
    expect(roleLabel('MERCHANT')).toBe('Merchant');
    expect(roleLabel('COURIER')).toBe('Courier');
    expect(roleLabel('DISPATCHER')).toBe('Dispatcher');
    expect(roleLabel('ADMIN')).toBe('Administrator');
    expect(roleLabel(null)).toBe('');
  });

  it('greets by first name and ignores bracketed notes', () => {
    expect(firstName('Nimali Perera')).toBe('Nimali');
    expect(firstName('Apex Goods (Merchant)')).toBe('Apex');
    expect(firstName('  ')).toBe('');
    expect(initials('Nimali Perera')).toBe('NP');
    expect(initials('Apex Goods (Merchant)')).toBe('AG');
  });

  it('shortens ids inside references and leaves other values alone', () => {
    expect(shortRef('RCP-65989125-5562-4f10-9943-e2b83b4a9a66')).toBe('RCP-65989125');
    expect(shortRef('65989125-5562-4f10-9943-e2b83b4a9a66')).toBe('65989125');
    expect(shortRef('INV-2026-0042')).toBe('INV-2026-0042');
    expect(shortRef(null)).toBe('');
  });

  it('writes dates and times the way people read them, in Sri Lanka time', () => {
    expect(formatWhen('2026-12-05T09:10:00Z')).toBe('5 Dec 2026, 2:40 pm');
    expect(formatWhen('2026-12-05T02:36:00Z', 'time')).toBe('8:06 am');
    expect(formatWhen('2026-12-05T15:06:00Z', 'time')).toBe('8:36 pm');
    expect(formatWhen('2026-12-05T09:10:00Z', 'date')).toBe('5 Dec 2026');
    expect(formatWhen('not a date')).toBe('');
    expect(formatWhen(null)).toBe('');
    expect(new WhenPipe().transform('2026-12-05T09:10:00Z', 'date')).toBe('5 Dec 2026');
  });

  it('writes weights with the unit', () => {
    expect(formatWeight(1.5)).toBe('1.5 kg');
    expect(formatWeight(2)).toBe('2 kg');
    expect(formatWeight(null)).toBe('');
  });

  it('turns enum values and field names into words', () => {
    expect(humanize('OUT_FOR_DELIVERY')).toBe('Out for delivery');
    expect(fieldLabel('contactEmail')).toBe('Contact email');
    expect(fieldLabel('dropoff.city')).toBe('Dropoff city');
  });
});
