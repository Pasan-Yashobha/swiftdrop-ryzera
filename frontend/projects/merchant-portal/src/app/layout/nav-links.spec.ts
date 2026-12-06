import { homePathFor, navLinksFor } from './nav-links';

describe('navLinksFor', () => {
  const labels = (...args: Parameters<typeof navLinksFor>) => navLinksFor(...args).map((link) => link.label);

  it('offers visitors tracking and sign in', () => {
    expect(labels(null, null)).toEqual(['Track a parcel', 'Sign in']);
  });

  it('gives a customer tracking, the fee estimate and receipts', () => {
    expect(labels('CUSTOMER', null)).toEqual(['Home', 'Track a parcel', 'Fee estimate', 'Receipts']);
  });

  it('sends administrators and dispatchers to the dispatch console', () => {
    expect(labels('ADMIN', null)).toEqual(['Home', 'Dispatch console']);
    expect(labels('DISPATCHER', null)).toEqual(['Home', 'Dispatch console']);
  });

  it('sends a courier to the route board', () => {
    expect(navLinksFor('COURIER', null).map((link) => link.path)).toEqual(['/welcome', '/courier']);
  });

  it('follows the merchant application', () => {
    expect(labels('MERCHANT', null)).toEqual(['Register your business']);
    expect(labels('MERCHANT', 'PENDING')).toEqual(['Application status']);
    expect(labels('MERCHANT', 'REJECTED')).toEqual(['Application status']);
    expect(labels('MERCHANT', 'APPROVED')).toEqual(['Dashboard', 'Orders', 'Fee estimate', 'Invoices', 'Developers']);
  });
});

describe('homePathFor', () => {
  it('picks the home page for each person', () => {
    expect(homePathFor(null, null)).toBe('/login');
    expect(homePathFor('CUSTOMER', null)).toBe('/welcome');
    expect(homePathFor('COURIER', null)).toBe('/welcome');
    expect(homePathFor('MERCHANT', null)).toBe('/onboarding');
    expect(homePathFor('MERCHANT', 'PENDING')).toBe('/status');
    expect(homePathFor('MERCHANT', 'APPROVED')).toBe('/dashboard');
  });
});
