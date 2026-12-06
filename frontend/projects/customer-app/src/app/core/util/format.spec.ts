import { HttpErrorResponse } from '@angular/common/http';
import {
  actorLabel,
  compactPhone,
  deliveryTypeLabel,
  firstName,
  formatAmount,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPhone,
  formatTime,
  formatWeight,
  friendlyError,
  initials,
  isActiveStatus,
  progressIndex,
  shortRef,
  sizeLabel,
  statusBadgeClass,
  statusLabel,
} from './format';

describe('format helpers', () => {
  it('turns statuses into plain words', () => {
    expect(statusLabel('CREATED')).toBe('Booked');
    expect(statusLabel('ASSIGNED')).toBe('Rider assigned');
    expect(statusLabel('IN_TRANSIT')).toBe('In transit');
    expect(statusLabel('FAILED')).toBe('Delivery failed');
    expect(statusLabel('SOMETHING_NEW')).toBe('Something new');
    expect(statusLabel(null)).toBe('');
  });

  it('maps statuses to badge classes', () => {
    expect(statusBadgeClass('IN_TRANSIT')).toBe('badge--in_transit');
    expect(statusBadgeClass('RESCHEDULED')).toBe('badge--warning');
    expect(statusBadgeClass('whatever')).toBe('badge--neutral');
  });

  it('places statuses on the progress bar', () => {
    expect(progressIndex('CREATED')).toBe(0);
    expect(progressIndex('PICKED_UP')).toBe(1);
    expect(progressIndex('OUT_FOR_DELIVERY')).toBe(3);
    expect(progressIndex('DELIVERED')).toBe(4);
    expect(progressIndex('CANCELLED')).toBeNull();
    expect(isActiveStatus('IN_TRANSIT')).toBeTrue();
    expect(isActiveStatus('DELIVERED')).toBeFalse();
  });

  it('formats money, weight, sizes and services', () => {
    expect(formatMoney(1240)).toBe('LKR 1,240.00');
    expect(formatMoney(55.5, 'LKR')).toBe('LKR 55.50');
    expect(formatAmount(1240)).toBe('1,240.00');
    expect(formatWeight(1.5)).toBe('1.5 kg');
    expect(formatWeight(2)).toBe('2 kg');
    expect(formatWeight(0.255)).toBe('0.26 kg');
    expect(sizeLabel('MEDIUM')).toBe('Medium');
    expect(deliveryTypeLabel('EXPRESS')).toBe('Express');
  });

  it('formats dates as 5 Dec 2026, 2:40 pm', () => {
    const d = new Date(2026, 11, 5, 14, 40);
    expect(formatDate(d)).toBe('5 Dec 2026');
    expect(formatTime(d)).toBe('2:40 pm');
    expect(formatDateTime(d)).toBe('5 Dec 2026, 2:40 pm');
    expect(formatTime(new Date(2026, 0, 1, 0, 5))).toBe('12:05 am');
    expect(formatTime(new Date(2026, 0, 1, 12, 0))).toBe('12:00 pm');
    expect(formatDateTime('not a date')).toBe('');
  });

  it('formats Sri Lankan phone numbers', () => {
    expect(formatPhone('+94771234567')).toBe('077 123 4567');
    expect(formatPhone('0771234567')).toBe('077 123 4567');
    expect(formatPhone('+447700900123')).toBe('+447700900123');
    expect(compactPhone(' 077 123-4567 ')).toBe('0771234567');
  });

  it('shortens ids and names', () => {
    expect(shortRef('b6f2b48e-28b3-4613-8ad8-3f5f3e9b1101')).toBe('b6f2b48e');
    expect(firstName('Nimali Perera')).toBe('Nimali');
    expect(initials('Nimali Perera')).toBe('NP');
    expect(initials('Kasun')).toBe('K');
    expect(actorLabel('COURIER')).toBe('Rider');
    expect(actorLabel('SYSTEM')).toBe('');
  });

  it('keeps internals out of error messages', () => {
    const plain = new HttpErrorResponse({ status: 409, error: { message: 'Parcel is already cancelled' } });
    const leaky = new HttpErrorResponse({ status: 404, error: { message: 'Parcel not found: b6f2b48e-28b3-4613-8ad8-3f5f3e9b1101' } });
    const enumy = new HttpErrorResponse({ status: 409, error: { message: "Parcel is in terminal status 'DELIVERED'" } });
    expect(friendlyError(plain, 'fallback')).toBe('Parcel is already cancelled');
    expect(friendlyError(leaky, 'fallback')).toBe('fallback');
    expect(friendlyError(new HttpErrorResponse({ status: 0 }), 'fallback')).toBe('fallback');
    expect(friendlyError(enumy, 'fallback')).toBe('fallback');
  });
});
