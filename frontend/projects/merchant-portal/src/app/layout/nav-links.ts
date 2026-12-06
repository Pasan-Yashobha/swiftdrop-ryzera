import { UserRole } from '../core/models/auth.model';
import { MerchantStatus } from '../core/models/merchant.model';

export interface NavLink {
  path: string;
  label: string;
}

const GUEST_LINKS: readonly NavLink[] = [
  { path: '/track', label: 'Track a parcel' },
  { path: '/login', label: 'Sign in' },
];

const APPROVED_LINKS: readonly NavLink[] = [
  { path: '/dashboard', label: 'Dashboard' },
  { path: '/orders', label: 'Orders' },
  { path: '/estimate', label: 'Fee estimate' },
  { path: '/invoices', label: 'Invoices' },
  { path: '/developers', label: 'Developers' },
];

const UNAPPROVED_LINKS: readonly NavLink[] = [{ path: '/status', label: 'Application status' }];

const ONBOARDING_LINKS: readonly NavLink[] = [
  { path: '/onboarding', label: 'Register your business' },
];

const HOME_LINK: NavLink = { path: '/welcome', label: 'Home' };

/** Navigation for accounts that are not merchants; merchants use the status-based lists above. */
const ROLE_LINKS: Readonly<Record<Exclude<UserRole, 'MERCHANT'>, readonly NavLink[]>> = {
  CUSTOMER: [
    HOME_LINK,
    { path: '/track', label: 'Track a parcel' },
    { path: '/estimate', label: 'Fee estimate' },
    { path: '/receipts', label: 'Receipts' },
  ],
  ADMIN: [HOME_LINK, { path: '/admin/dispatch', label: 'Dispatch console' }],
  DISPATCHER: [HOME_LINK, { path: '/admin/dispatch', label: 'Dispatch console' }],
  COURIER: [HOME_LINK, { path: '/courier', label: 'Route board' }],
};

/**
 * The main navigation for who is signed in: visitors, each role, and merchants by application state
 * (no business yet, waiting or rejected, approved). The business profile lives in the account menu.
 */
export function navLinksFor(
  role: UserRole | null,
  merchantStatus: MerchantStatus | null,
): readonly NavLink[] {
  if (role === null) {
    return GUEST_LINKS;
  }
  if (role !== 'MERCHANT') {
    return ROLE_LINKS[role];
  }
  if (merchantStatus === null) {
    return ONBOARDING_LINKS;
  }
  return merchantStatus === 'APPROVED' ? APPROVED_LINKS : UNAPPROVED_LINKS;
}

/** Where the brand mark leads: the person's own home page. */
export function homePathFor(role: UserRole | null, merchantStatus: MerchantStatus | null): string {
  if (role === null) {
    return '/login';
  }
  if (role !== 'MERCHANT') {
    return '/welcome';
  }
  if (merchantStatus === null) {
    return '/onboarding';
  }
  return merchantStatus === 'APPROVED' ? '/dashboard' : '/status';
}
