import { DiscountType, PromoCode } from '../../core/models/pricing.model';
import { dayBefore, formatDay } from './date-range';

/**
 * Presentation helpers for the pricing pages: money, discounts, usage, validity and the effect of a rate card,
 * in the words DESIGN.md asks for (`LKR 450.00`, `10% off`, `14 of 100 used`, `5 Dec 2026`).
 */

const MONEY = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PLAIN = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** `LKR 1,240.00`. */
export function lkr(amount: number): string {
  return `LKR ${MONEY.format(amount)}`;
}

/** `1.5 kg`. */
export function kg(weight: number): string {
  return `${PLAIN.format(weight)} kg`;
}

/** `10% off`, `12.5% off`, `LKR 200 off`, `LKR 150.50 off`. */
export function discountLabel(type: DiscountType, value: number): string {
  if (type === 'PERCENT') {
    return `${PLAIN.format(value)}% off`;
  }
  const amount = Number.isInteger(value) ? PLAIN.format(value) : MONEY.format(value);
  return `LKR ${amount} off`;
}

/** `14 of 100 used`, `Not used yet, no limit`, `3 used, no limit`. */
export function usageLabel(used: number, max: number | null): string {
  if (max === null || max === undefined) {
    return used === 0 ? 'Not used yet, no limit' : `${PLAIN.format(used)} used, no limit`;
  }
  return `${PLAIN.format(used)} of ${PLAIN.format(max)} used`;
}

/**
 * `From 5 Dec 2026` and `Until 31 Dec 2026` (or `No end date`), the two lines of a validity cell. The stored end
 * date is exclusive, so people see the last day it still applies.
 */
export function validityLines(from: string, to: string | null): [string, string] {
  return [`From ${formatDay(from)}`, to ? `Until ${formatDay(dayBefore(to))}` : 'No end date'];
}

export type PeriodStatus = 'active' | 'upcoming' | 'expired' | 'used-up' | 'off';

export interface StatusView {
  label: string;
  tone: 'success' | 'info' | 'warning' | 'neutral';
  /** Sprite icon, so the status never relies on colour alone. */
  icon: string;
}

const STATUS_VIEWS: Readonly<Record<PeriodStatus, StatusView>> = {
  active: { label: 'Active', tone: 'success', icon: 'circle-check' },
  upcoming: { label: 'Upcoming', tone: 'info', icon: 'calendar-clock' },
  expired: { label: 'Expired', tone: 'neutral', icon: 'history' },
  'used-up': { label: 'Used up', tone: 'warning', icon: 'circle-x' },
  off: { label: 'Switched off', tone: 'neutral', icon: 'power' },
};

export function statusView(status: PeriodStatus): StatusView {
  return STATUS_VIEWS[status];
}

/**
 * Where a dated record stands today. The end date is exclusive: a card ending on 1 Jan 2027 last applies on
 * 31 Dec 2026. A record switched off by an admin reads as switched off whatever its dates.
 */
export function periodStatus(
  record: { active: boolean; validFrom: string; validTo: string | null },
  day: string,
): PeriodStatus {
  if (!record.active) {
    return 'off';
  }
  if (record.validFrom > day) {
    return 'upcoming';
  }
  if (record.validTo && record.validTo <= day) {
    return 'expired';
  }
  return 'active';
}

/** As periodStatus, plus `used-up` for an active code that reached its usage limit. */
export function promoStatus(promo: PromoCode, day: string): PeriodStatus {
  const status = periodStatus(promo, day);
  return status === 'active' && promo.maxUses !== null && promo.usedCount >= promo.maxUses
    ? 'used-up'
    : status;
}

export type SizeClass = 'small' | 'medium' | 'large';

export interface CardFees {
  baseFee: number;
  perKgFee: number;
  smallSurcharge: number;
  mediumSurcharge: number;
  largeSurcharge: number;
  expressMultiplier: number | null;
}

export interface PriceExample {
  standard: number;
  /** Null when Express is not offered on the route. */
  express: number | null;
}

const toCents = (amount: number) => Math.round(amount * 100);

/**
 * What a parcel costs on a card, the way the Pricing service works it out: base fare + per kg × weight + the size
 * surcharge, each rounded to cents; Express adds (multiplier − 1) × that price. Null while any number is missing
 * or not a number, so the page never shows a price it cannot back up.
 */
export function priceExample(fees: Partial<Record<keyof CardFees, unknown>>, weightKg: number, size: SizeClass): PriceExample | null {
  const base = readNumber(fees.baseFee);
  const perKg = readNumber(fees.perKgFee);
  const surcharge = readNumber(fees[`${size}Surcharge`]);
  if (base === null || perKg === null || surcharge === null || base < 0 || perKg < 0 || surcharge < 0) {
    return null;
  }
  const standardCents = toCents(base) + toCents(perKg * weightKg) + toCents(surcharge);
  const multiplier = readNumber(fees.expressMultiplier);
  const express =
    multiplier !== null && multiplier >= 1
      ? (standardCents + Math.round(standardCents * (multiplier - 1))) / 100
      : null;
  return { standard: standardCents / 100, express };
}

/** `1.5 × Standard` with `50% more` below it, or `Not offered`. */
export function expressLabel(multiplier: number | null): { main: string; sub: string } {
  if (multiplier === null || multiplier === undefined) {
    return { main: 'Not offered', sub: '' };
  }
  const extra = Math.round((multiplier - 1) * 10000) / 100;
  return extra > 0
    ? { main: `${PLAIN.format(multiplier)} × Standard`, sub: `${PLAIN.format(extra)}% more` }
    : { main: 'Same as Standard', sub: '' };
}

function readNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}
