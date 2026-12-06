import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { humanize } from '../../util/format';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

interface Presentation {
  label: string;
  tone: BadgeTone;
}

const PRESENTATIONS: Readonly<Record<string, Presentation>> = {
  // Notifications
  PENDING: { label: 'Pending', tone: 'info' },
  SENT: { label: 'Sent', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'danger' },
  SKIPPED: { label: 'Skipped', tone: 'neutral' },
  // Webhook deliveries
  RETRYING: { label: 'Retrying', tone: 'warning' },
  DELIVERED: { label: 'Delivered', tone: 'success' },
  // Webhook attempt outcomes
  RETRY: { label: 'Will retry', tone: 'warning' },
  SUCCESS: { label: 'Accepted', tone: 'success' },
  // Templates, rate cards, promo codes
  ACTIVE: { label: 'Active', tone: 'success' },
  INACTIVE: { label: 'Inactive', tone: 'neutral' },
  // Merchants (PENDING is shared with notifications above)
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  SUSPENDED: { label: 'Suspended', tone: 'warning' },
  // Health of the platform parts (system status page)
  UP: { label: 'Working', tone: 'success' },
  DOWN: { label: 'Not responding', tone: 'danger' },
  OUT_OF_SERVICE: { label: 'Out of service', tone: 'warning' },
  UNKNOWN: { label: 'Unknown', tone: 'neutral' },
};

/** The words and tone a status is shown with. Unknown values read as a humanised word in a neutral tone. */
export function statusPresentation(status: string): Presentation {
  return PRESENTATIONS[status] ?? { label: humanize(status), tone: 'neutral' };
}

/**
 * Status badge (shared `.badge` with a dot). Colour is never the only signal: the status is always spelled out
 * in words.
 */
@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span [class]="'badge badge--dot badge--' + presentation().tone">{{ presentation().label }}</span>`,
})
export class StatusBadge {
  /** A status value; unknown values render neutrally with a humanised label. */
  readonly status = input.required<string>();

  protected readonly presentation = computed(() => statusPresentation(this.status()));
}
