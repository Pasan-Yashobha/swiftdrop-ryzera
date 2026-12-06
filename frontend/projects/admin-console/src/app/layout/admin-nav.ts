/**
 * The admin console's left navigation. To add a page:
 *   1. add a lazy route under the `admin` route in app.routes.ts (with the guard for its role), and
 *   2. add an item here, in the section it belongs to, pointing at that route.
 * Nothing else in the shell needs to change.
 */
export interface AdminNavItem {
  label: string;
  /** Absolute router path, e.g. `/admin/notifications`. */
  path: string;
  /** Roles that can view this item in navigation. Defaults to ADMIN only if omitted. */
  roles?: readonly ('ADMIN' | 'DISPATCHER')[];
  /** Icon id from the shared sprite (`img/icons.svg`). */
  icon?: string;
}

export interface AdminNavSection {
  heading: string;
  items: readonly AdminNavItem[];
}

export const ADMIN_NAV: readonly AdminNavSection[] = [
  {
    heading: 'Overview',
    items: [
      { label: 'Reports', path: '/admin/reports', roles: ['ADMIN', 'DISPATCHER'], icon: 'chart-column' },
    ],
  },
  {
    heading: 'People and businesses',
    items: [
      { label: 'Merchants', path: '/admin/merchants', roles: ['ADMIN'], icon: 'store' },
      { label: 'Users', path: '/admin/users', roles: ['ADMIN'], icon: 'users' },
    ],
  },
  {
    heading: 'Messages',
    items: [
      { label: 'Notification logs', path: '/admin/notifications', icon: 'mails' },
      { label: 'Webhook deliveries', path: '/admin/webhooks', icon: 'webhook' },
    ],
  },
  {
    heading: 'Pricing and documents',
    items: [
      { label: 'Delivery zones', path: '/admin/pricing/zones', icon: 'map' },
      { label: 'Rate cards', path: '/admin/pricing/rate-cards', icon: 'tag' },
      { label: 'Promo codes', path: '/admin/pricing/promo-codes', icon: 'percent' },
      { label: 'Receipts', path: '/admin/receipts', icon: 'receipt' },
      { label: 'Invoices', path: '/admin/invoices', icon: 'file-text' },
    ],
  },
  {
    heading: 'Platform',
    items: [
      { label: 'Audit log', path: '/admin/audit', icon: 'scroll-text' },
      { label: 'System status', path: '/admin/system', icon: 'activity' },
    ],
  },
];
