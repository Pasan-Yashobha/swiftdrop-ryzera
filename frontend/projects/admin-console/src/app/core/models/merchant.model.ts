export const MERCHANT_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;
export type MerchantStatus = (typeof MERCHANT_STATUSES)[number];

/** One merchant as the Merchant service shows it to administrators (GET /admin/merchants). */
export interface AdminMerchant {
  id: string;
  businessName: string;
  businessRegNo: string | null;
  contactEmail: string;
  contactPhone: string | null;
  addressLine: string | null;
  city: string | null;
  website: string | null;
  status: MerchantStatus;
  /** Why the last reject or suspend decision was taken; null for other decisions. */
  decisionReason: string | null;
  decidedAt: string | null;
  rateLimitPerMinute: number;
  createdAt: string;
  updatedAt: string;
  /** Identity user id of the merchant's owner. */
  ownerUserId: string;
  /** Identity user id of the admin who took the last decision. */
  decidedBy: string | null;
}

export interface MerchantFilters {
  status?: MerchantStatus | null;
  /** Matches the business name or contact email (case-insensitive contains). */
  search?: string | null;
}

export interface MerchantQuery extends MerchantFilters {
  page: number;
  size: number;
}
