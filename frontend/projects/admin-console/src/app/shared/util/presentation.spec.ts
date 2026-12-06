import {
  formatDate,
  formatDateTime,
  formatPhone,
  formatTime,
  humanize,
  initials,
  plural,
  shortRef,
} from './format';
import {
  auditActionLabel,
  entityTypeLabel,
  httpResponseLabel,
  platformPart,
  roleLabel,
  webhookEventLabel,
} from './labels';

describe('format helpers', () => {
  // Built from local parts so the expectation does not depend on the machine's time zone.
  const afternoon = new Date(2026, 11, 5, 14, 40);
  const morning = new Date(2026, 8, 1, 0, 5);

  it('writes dates and times the way people read them', () => {
    expect(formatDateTime(afternoon)).toBe('5 Dec 2026, 2:40 pm');
    expect(formatDateTime(morning)).toBe('1 Sep 2026, 12:05 am');
    expect(formatDate(afternoon)).toBe('5 Dec 2026');
    expect(formatTime(afternoon)).toBe('2:40 pm');
    expect(formatDateTime(afternoon.toISOString())).toBe('5 Dec 2026, 2:40 pm');
  });

  it('returns empty text for missing or unreadable dates', () => {
    expect(formatDateTime(null)).toBe('');
    expect(formatDateTime('')).toBe('');
    expect(formatDateTime('not a date')).toBe('');
  });

  it('shortens ids to 8 characters', () => {
    expect(shortRef('bedcd5b3-41a0-4d57-8db7-7a1fa6e52e3e')).toBe('bedcd5b3');
    expect(shortRef(null)).toBe('');
  });

  it('writes Sri Lankan mobile numbers the local way', () => {
    expect(formatPhone('+94771234567')).toBe('077 123 4567');
    expect(formatPhone('0771234567')).toBe('077 123 4567');
    expect(formatPhone('+447700900123')).toBe('+447700900123');
    expect(formatPhone(null)).toBe('');
  });

  it('humanises codes, builds initials and counts', () => {
    expect(humanize('OUT_OF_SERVICE')).toBe('Out of service');
    expect(humanize('parcel.status')).toBe('Parcel status');
    expect(initials('Nimali Perera')).toBe('NP');
    expect(initials('Kasun')).toBe('K');
    expect(initials('Apex Goods (Merchant)')).toBe('AG');
    expect(initials('')).toBe('?');
    expect(plural(1, 'record')).toBe('1 record');
    expect(plural(1200, 'record')).toBe('1,200 records');
  });
});

describe('labels', () => {
  it('names roles in plain words', () => {
    expect(roleLabel('ADMIN')).toBe('Administrator');
    expect(roleLabel('DISPATCHER')).toBe('Dispatcher');
    expect(roleLabel('CUSTOMER')).toBe('Customer');
    expect(roleLabel(null)).toBe('');
  });

  it('turns audit action codes into sentences, also for codes it does not know', () => {
    expect(auditActionLabel('MERCHANT_APPROVED')).toBe('Merchant approved');
    expect(auditActionLabel('USER_REGISTERED')).toBe('Account created');
    expect(auditActionLabel('ADMIN_SETTINGS_CHANGED')).toBe('Admin settings changed');
    expect(entityTypeLabel('USER')).toBe('Account');
    expect(entityTypeLabel('PARCEL')).toBe('Parcel');
  });

  it('describes webhook events without routing keys', () => {
    expect(webhookEventLabel('parcel.status.out_for_delivery')).toBe('Out for delivery');
    expect(webhookEventLabel('parcel.created')).toBe('Parcel booked');
    expect(webhookEventLabel('parcel.status.on_hold')).toBe('On hold');
  });

  it('says what the receiving server answered', () => {
    expect(httpResponseLabel(200)).toBe('Accepted (200)');
    expect(httpResponseLabel(503)).toBe('Server error (503)');
    expect(httpResponseLabel(404)).toBe('Address not found (404)');
    expect(httpResponseLabel(null)).toBe('No answer yet');
  });

  it('gives every platform part a human name', () => {
    expect(platformPart('identity').name).toBe('Sign-in and accounts');
    expect(platformPart('notification').name).toBe('Emails and text messages');
    expect(platformPart('new-thing')).toEqual({ name: 'New thing', role: '' });
  });
});
