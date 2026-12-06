import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { WebhookAdminApi } from '../../core/api/webhook-admin.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { DeliveryAttempt, WebhookDelivery, WebhookDeliveryDetail } from '../../core/models/webhook.model';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { StatusBadge } from '../../shared/ui/status-badge/status-badge';
import { TechnicalDetails, TechnicalItem } from '../../shared/ui/technical-details/technical-details';
import { formatDateTime, plural } from '../../shared/util/format';
import { httpResponseLabel, webhookEventLabel } from '../../shared/util/labels';
import { prettyJson } from '../../shared/util/pretty-json';

/** How long an attempt took, in words. */
export function durationLabel(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) {
    return '';
  }
  return ms < 1000 ? `took ${ms} ms` : `took ${(ms / 1000).toFixed(1)} s`;
}

export interface AttemptErrorGroup {
  /** `Try 2` or `Tries 1 to 6`. */
  tries: string;
  error: string;
}

/** Joins tries in a row that failed with the same error, so six identical lines read as one. */
export function groupAttemptErrors(attempts: readonly DeliveryAttempt[]): AttemptErrorGroup[] {
  const groups: { first: number; last: number; error: string }[] = [];
  for (const attempt of attempts) {
    if (!attempt.error) {
      continue;
    }
    const previous = groups.at(-1);
    if (previous && previous.error === attempt.error && previous.last === attempt.attemptNo - 1) {
      previous.last = attempt.attemptNo;
    } else {
      groups.push({ first: attempt.attemptNo, last: attempt.attemptNo, error: attempt.error });
    }
  }
  return groups.map((g) => ({
    tries: g.first === g.last ? `Try ${g.first}` : `Tries ${g.first} to ${g.last}`,
    error: g.error,
  }));
}

/**
 * Modal with everything about one webhook delivery, in words first: what was sent to which business, its status,
 * and every attempt with the answer it got. The address, headers, payload, raw answers and references are behind
 * closed disclosures for whoever has to debug the business's system. All content is rendered as text.
 */
@Component({
  selector: 'app-delivery-detail-dialog',
  imports: [StatusBadge, ErrorAlert, TableSkeleton, TechnicalDetails],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './delivery-detail-dialog.html',
  styleUrls: ['../../shared/ui/dialog.css', './delivery-detail-dialog.css'],
})
export class DeliveryDetailDialog {
  /** Ids with a replay in flight (owned by the page). */
  readonly replaying = input<ReadonlySet<string>>(new Set());
  /** Asks the page to replay (it confirms first). */
  readonly replay = output<WebhookDelivery>();

  /** The row the dialog was opened for; replaced by fresher data as it arrives. */
  protected readonly summary = signal<WebhookDelivery | null>(null);
  protected readonly detail = signal<WebhookDeliveryDetail | null>(null);
  protected readonly merchant = signal('A business');
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);

  protected readonly title = computed(
    () => `${webhookEventLabel(this.summary()?.eventType)} to ${this.merchant()}`,
  );
  protected readonly headers = computed(() =>
    Object.entries(this.detail()?.requestHeaders ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  );
  protected readonly payload = computed(() => prettyJson(this.detail()?.payload));
  protected readonly attemptErrors = computed(() => groupAttemptErrors(this.detail()?.attemptLog ?? []));
  protected readonly technical = computed<TechnicalItem[]>(() => {
    const d = this.summary();
    if (!d) {
      return [];
    }
    return [
      { label: 'Delivery reference', value: d.id },
      { label: 'Event reference', value: d.eventId },
      { label: 'Business reference', value: d.merchantId },
      { label: 'Last sent again by', value: this.detail()?.lastReplayedBy },
    ];
  });

  protected readonly dateTime = formatDateTime;
  protected readonly response = httpResponseLabel;
  protected readonly duration = durationLabel;
  protected readonly plural = plural;

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly api = inject(WebhookAdminApi);
  private request: Subscription | null = null;
  private returnFocusTo: HTMLElement | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
  }

  get isOpen(): boolean {
    return this.dialog().nativeElement.open;
  }

  open(delivery: WebhookDelivery, merchantName = 'A business', trigger: HTMLElement | null = null): void {
    this.returnFocusTo = trigger;
    this.merchant.set(merchantName);
    this.summary.set(delivery);
    this.detail.set(null);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
    this.load();
  }

  /** Takes in a row the page received (e.g. after a replay) and reloads the full detail. */
  update(delivery: WebhookDelivery): void {
    if (this.summary()?.id !== delivery.id) {
      return;
    }
    this.summary.set(delivery);
    this.detail.update((detail) => (detail ? { ...detail, ...delivery } : detail));
    if (this.isOpen) {
      this.load();
    }
  }

  protected load(): void {
    const id = this.summary()?.id;
    if (!id) {
      return;
    }
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api.get(id).subscribe({
      next: (detail) => {
        this.detail.set(detail);
        this.summary.set(detail);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** Fires for every way the dialog closes, including Escape. */
  protected onClosed(): void {
    this.request?.unsubscribe();
    this.summary.set(null);
    this.detail.set(null);
    this.returnFocusTo?.focus();
    this.returnFocusTo = null;
  }
}
