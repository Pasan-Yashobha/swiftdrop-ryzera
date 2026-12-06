import { OrderSource, ParcelSize } from '../../../core/models/order.model';

export const PARCEL_SIZE_LABELS: Readonly<Record<ParcelSize, string>> = {
  SMALL: 'Small',
  MEDIUM: 'Medium',
  LARGE: 'Large',
};

/** What fits each size, shown on the size choices of the order form. */
export const PARCEL_SIZE_HINTS: Readonly<Record<ParcelSize, string>> = {
  SMALL: 'Envelopes and small boxes',
  MEDIUM: 'A shoe box or a small carton',
  LARGE: 'Bulky or awkward parcels',
};

/** How the order reached SwiftDrop, in words. */
export const ORDER_SOURCE_LABELS: Readonly<Record<OrderSource, string>> = {
  API: 'Created through the API',
  PORTAL: 'Created in this portal',
  BULK: 'Bulk upload',
};

/** "Test order" for a sandbox order, "Live order" otherwise. */
export function orderTypeLabel(sandbox: boolean): string {
  return sandbox ? 'Test order' : 'Live order';
}
