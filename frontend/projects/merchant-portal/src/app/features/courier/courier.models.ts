/** DTOs mirror Courier's implemented delivery API; no recipient/address data is returned. */
export type DeliveryStatus =
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'FAILED'
  | 'REASSIGNED';
export type CourierTab = 'today' | 'history';
export interface AssignedDeliveryResponse {
  assignmentId: string;
  parcelId: string;
  courierId: string;
  trackingNo: string | null;
  status: DeliveryStatus;
  assignedAt: string;
  completedAt: string | null;
  failureReason: string | null;
}
export interface RouteStop extends AssignedDeliveryResponse {
  /** Display index only, not a dispatch routing priority. */
  stopNumber: number;
}
/** Where a parcel goes, read from the public tracking view (no names, no street addresses). */
export interface StopRoute {
  from: string | null;
  to: string | null;
}
export interface DeliveryStatusUpdateRequest {
  status: DeliveryStatus;
  recipientName?: string;
  failureReason?: string;
  otp?: string;
  photoObjectKey?: string;
}
export interface DeliveryStatusResponse {
  parcelId: string;
  trackingNo: string | null;
  previousStatus: string;
  status: DeliveryStatus;
  updatedAt: string;
}
export const FAILURE_REASONS = [
  { code: 'NOT_HOME', label: 'Nobody was home' },
  { code: 'ADDRESS_NOT_FOUND', label: 'Could not find the address' },
  { code: 'REFUSED', label: 'The recipient refused it' },
  { code: 'DAMAGED', label: 'The parcel is damaged' },
  { code: 'ACCESS_RESTRICTED', label: 'Could not get access' },
  { code: 'WEATHER', label: 'Weather made it unsafe' },
  { code: 'OTHER', label: 'Something else' },
] as const;
/** Intersection of M7 request statuses and the inspected M4 transition table.
 * The server remains authoritative; its current state may differ from this projection.
 */
export const NEXT_STATUSES: Readonly<Record<DeliveryStatus, readonly DeliveryStatus[]>> = {
  ASSIGNED: ['PICKED_UP', 'FAILED'],
  PICKED_UP: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'FAILED'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY', 'FAILED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED'],
  FAILED: ['OUT_FOR_DELIVERY'],
  DELIVERED: [],
  REASSIGNED: [],
};

const STATUS_LABELS: Readonly<Record<DeliveryStatus, string>> = {
  ASSIGNED: 'To pick up',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED: 'Delivery failed',
  REASSIGNED: 'Moved to another rider',
};

/** The status in the words a rider reads: `OUT_FOR_DELIVERY` -> `Out for delivery`. */
export function statusLabel(status: string): string {
  const known = STATUS_LABELS[status as DeliveryStatus];
  if (known) {
    return known;
  }
  const words = status.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The shared badge modifier for a status (`badge--out_for_delivery`, ...). */
export function statusBadgeClass(status: DeliveryStatus): string {
  switch (status) {
    case 'REASSIGNED':
      return 'badge--cancelled';
    case 'FAILED':
      return 'badge--failed';
    default:
      return `badge--${status.toLowerCase()}`;
  }
}

/** The plain-words label of a failure reason code; unknown codes are humanised, never shown raw. */
export function failureReasonLabel(code: string | null | undefined): string {
  if (!code) {
    return '';
  }
  const known = FAILURE_REASONS.find((reason) => reason.code === code);
  if (known) {
    return known.label;
  }
  const words = code.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The button text for moving a stop to `status`. */
export function actionLabel(status: DeliveryStatus, from?: DeliveryStatus): string {
  switch (status) {
    case 'PICKED_UP':
      return 'Mark picked up';
    case 'IN_TRANSIT':
      return 'Mark in transit';
    case 'OUT_FOR_DELIVERY':
      return from === 'FAILED' ? 'Try delivery again' : 'Start delivery';
    case 'DELIVERED':
      return 'Mark delivered';
    case 'FAILED':
      return 'Could not deliver';
    default:
      return statusLabel(status);
  }
}

/** A stop that still needs the rider (not delivered, failed or moved away). */
export function isOpenStop(status: DeliveryStatus): boolean {
  return status !== 'DELIVERED' && status !== 'FAILED' && status !== 'REASSIGNED';
}

/** Availability field read from the existing CourierProfileResponse; other profile fields are unused here. */
export interface CourierProfileResponse {
  isAvailable: boolean;
}
export interface UpdateAvailabilityRequest {
  available: boolean;
}
