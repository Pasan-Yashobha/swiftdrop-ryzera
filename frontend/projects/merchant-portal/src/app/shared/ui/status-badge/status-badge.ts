import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { humanize } from '../../util/present';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

interface Presentation {
  label: string;
  tone: BadgeTone;
}

const PRESENTATIONS: Readonly<Record<string, Presentation>> = {
  // Orders
  PENDING: { label: 'Pending', tone: 'warning' },
  CREATED: { label: 'Created', tone: 'info' },
  ASSIGNED: { label: 'Rider assigned', tone: 'info' },
  PICKED_UP: { label: 'Picked up', tone: 'info' },
  IN_TRANSIT: { label: 'In transit', tone: 'info' },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', tone: 'info' },
  DELIVERED: { label: 'Delivered', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'danger' },
  RESCHEDULED: { label: 'Rescheduled', tone: 'warning' },
  RETURNED: { label: 'Returned', tone: 'warning' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  // Merchants
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
  // API keys and OAuth clients
  ACTIVE: { label: 'Active', tone: 'success' },
  REVOKED: { label: 'Revoked', tone: 'neutral' },
};

/** A small symbol per tone, so the outcome never depends on colour alone. Hidden from screen readers. */
const ICONS: Readonly<Record<BadgeTone, string>> = {
  success: '✓',
  danger: '✕',
  warning: '!',
  info: '•',
  neutral: '–',
};

export function statusPresentation(status: string): Presentation {
  return PRESENTATIONS[status] ?? { label: humanize(status), tone: 'neutral' };
}

/**
 * Label for an order, merchant, API key or OAuth client status, built on the shared `.badge` classes.
 * Colour is never the only signal: every tone has its own symbol and the status is always spelled out.
 */
@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span [class]="'badge badge--' + presentation().tone"
    ><span class="badge__icon" aria-hidden="true">{{ icon() }}</span
    >{{ presentation().label }}</span
  >`,
  styles: `
    :host {
      display: inline-flex;
      vertical-align: middle;
    }
    .badge__icon {
      display: inline-grid;
      place-items: center;
      width: 0.9rem;
      font-size: 0.8em;
      line-height: 1;
    }
  `,
})
export class StatusBadge {
  /** An OrderStatus, MerchantStatus or CredentialStatus value; unknown values render neutrally. */
  readonly status = input.required<string>();

  protected readonly presentation = computed(() => statusPresentation(this.status()));
  protected readonly icon = computed(() => ICONS[this.presentation().tone]);
}
