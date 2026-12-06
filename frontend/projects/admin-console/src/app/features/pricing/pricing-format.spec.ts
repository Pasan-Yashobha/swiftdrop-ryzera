import { PromoCode } from '../../core/models/pricing.model';
import {
  discountLabel,
  expressLabel,
  kg,
  lkr,
  periodStatus,
  priceExample,
  promoStatus,
  statusView,
  usageLabel,
  validityLines,
} from './pricing-format';

describe('pricing-format', () => {
  it('writes money and weight the SwiftDrop way', () => {
    expect(lkr(1240)).toBe('LKR 1,240.00');
    expect(lkr(450.5)).toBe('LKR 450.50');
    expect(kg(1.5)).toBe('1.5 kg');
    expect(kg(2)).toBe('2 kg');
  });

  it('words a discount', () => {
    expect(discountLabel('PERCENT', 10)).toBe('10% off');
    expect(discountLabel('PERCENT', 12.5)).toBe('12.5% off');
    expect(discountLabel('FLAT', 200)).toBe('LKR 200 off');
    expect(discountLabel('FLAT', 1500)).toBe('LKR 1,500 off');
    expect(discountLabel('FLAT', 150.5)).toBe('LKR 150.50 off');
  });

  it('words the usage of a code', () => {
    expect(usageLabel(14, 100)).toBe('14 of 100 used');
    expect(usageLabel(0, null)).toBe('Not used yet, no limit');
    expect(usageLabel(3, null)).toBe('3 used, no limit');
  });

  it('words a validity period with an open end', () => {
    expect(validityLines('2026-12-05', null)).toEqual(['From 5 Dec 2026', 'No end date']);
    expect(validityLines('2026-12-05', '2027-01-01')).toEqual(['From 5 Dec 2026', 'Until 31 Dec 2026']);
  });

  describe('periodStatus', () => {
    const day = '2026-12-05';
    const record = (validFrom: string, validTo: string | null, active = true) => ({ active, validFrom, validTo });

    it('reads active, upcoming, expired and switched off', () => {
      expect(periodStatus(record('2026-12-01', null), day)).toBe('active');
      expect(periodStatus(record('2026-12-05', '2026-12-06'), day)).toBe('active');
      expect(periodStatus(record('2026-12-06', null), day)).toBe('upcoming');
      expect(periodStatus(record('2026-11-01', '2026-12-05'), day)).toBe('expired');
      expect(periodStatus(record('2026-12-01', null, false), day)).toBe('off');
    });

    it('marks a code that reached its limit as used up', () => {
      const promo = {
        active: true,
        validFrom: '2026-12-01',
        validTo: null,
        maxUses: 10,
        usedCount: 10,
      } as PromoCode;
      expect(promoStatus(promo, day)).toBe('used-up');
      expect(promoStatus({ ...promo, maxUses: null }, day)).toBe('active');
    });

    it('gives every status words and an icon', () => {
      expect(statusView('upcoming')).toEqual({ label: 'Upcoming', tone: 'info', icon: 'calendar-clock' });
      expect(statusView('off').label).toBe('Switched off');
    });
  });

  describe('priceExample', () => {
    const fees = {
      baseFee: 250,
      perKgFee: 60,
      smallSurcharge: 0,
      mediumSurcharge: 50,
      largeSurcharge: 120,
      expressMultiplier: 1.5,
    };

    it('adds base fare, weight and size surcharge, then the Express share', () => {
      expect(priceExample(fees, 2, 'medium')).toEqual({ standard: 420, express: 630 });
      expect(priceExample(fees, 0.5, 'large')).toEqual({ standard: 400, express: 600 });
    });

    it('rounds the Express share to cents like the server', () => {
      expect(priceExample({ ...fees, expressMultiplier: 1.333 }, 1, 'small')).toEqual({
        standard: 310,
        express: 413.23,
      });
    });

    it('has no Express price when Express is not offered', () => {
      expect(priceExample({ ...fees, expressMultiplier: null }, 2, 'medium')).toEqual({
        standard: 420,
        express: null,
      });
    });

    it('shows nothing while a number is missing or negative', () => {
      expect(priceExample({ ...fees, baseFee: null }, 2, 'medium')).toBeNull();
      expect(priceExample({ ...fees, perKgFee: '' }, 2, 'medium')).toBeNull();
      expect(priceExample({ ...fees, mediumSurcharge: -1 }, 2, 'medium')).toBeNull();
    });
  });

  it('words the Express multiplier', () => {
    expect(expressLabel(1.5)).toEqual({ main: '1.5 × Standard', sub: '50% more' });
    expect(expressLabel(1.25)).toEqual({ main: '1.25 × Standard', sub: '25% more' });
    expect(expressLabel(1)).toEqual({ main: 'Same as Standard', sub: '' });
    expect(expressLabel(null)).toEqual({ main: 'Not offered', sub: '' });
  });
});
