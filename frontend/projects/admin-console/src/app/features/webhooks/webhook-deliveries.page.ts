import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { MerchantAdminApi } from '../../core/api/merchant-admin.api';
import { WebhookAdminApi } from '../../core/api/webhook-admin.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { AdminMerchant } from '../../core/models/merchant.model';
import { PageResponse } from '../../core/models/page.model';
import {
  DELIVERY_STATUSES,
  DeliveryFilters,
  DeliveryStatus,
  WebhookDelivery,
} from '../../core/models/webhook.model';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Pagination } from '../../shared/ui/pagination/pagination';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { statusPresentation, StatusBadge } from '../../shared/ui/status-badge/status-badge';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { formatDateTime, formatTime, plural } from '../../shared/util/format';
import { httpResponseLabel, WEBHOOK_EVENT_OPTIONS, webhookEventLabel } from '../../shared/util/labels';
import { DeliveryDetailDialog } from './delivery-detail-dialog';

export const DELIVERY_PAGE_SIZE = 20;
/** The Merchant service's largest page: enough to name every business in a small installation in one request. */
export const MERCHANT_LOOKUP_SIZE = 100;

/** Words for the status filter. */
const STATUS_FILTER_LABELS: Readonly<Record<DeliveryStatus, string>> = {
  PENDING: 'Waiting to send',
  RETRYING: 'Retrying',
  DELIVERED: 'Delivered',
  FAILED: 'Failed (gave up)',
};

export type MerchantDirectory = ReadonlyMap<string, AdminMerchant>;

/** The business a delivery went to, by name when the merchant list has it. */
export function merchantName(directory: MerchantDirectory, merchantId: string): string {
  return directory.get(merchantId)?.businessName ?? 'A business';
}

/**
 * /admin/webhooks: every status update SwiftDrop sent to a business's own system, with its attempts, the last
 * answer in words and Send again for deliveries that gave up. Addresses, payloads and references are in the
 * detail dialog, behind disclosures.
 */
@Component({
  selector: 'app-webhook-deliveries-page',
  imports: [
    ReactiveFormsModule,
    StatusBadge,
    Pagination,
    ErrorAlert,
    EmptyState,
    TableSkeleton,
    ConfirmDialog,
    DeliveryDetailDialog,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './webhook-deliveries.page.html',
  styleUrls: ['../console-page.css', './webhook-deliveries.page.css'],
})
export class WebhookDeliveriesPage {
  protected readonly statuses = DELIVERY_STATUSES;
  protected readonly statusLabels = STATUS_FILTER_LABELS;
  protected readonly events = WEBHOOK_EVENT_OPTIONS;
  protected readonly eventLabel = webhookEventLabel;
  protected readonly response = httpResponseLabel;
  protected readonly dateTime = formatDateTime;
  protected readonly time = formatTime;

  protected readonly filters = new FormGroup({
    status: new FormControl<DeliveryStatus | ''>('', { nonNullable: true }),
    merchantId: new FormControl('', { nonNullable: true }),
    eventType: new FormControl('', { nonNullable: true }),
  });

  protected readonly result = signal<PageResponse<WebhookDelivery> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);
  /** Ids of the rows with a replay in flight. */
  protected readonly replaying = signal<ReadonlySet<string>>(new Set());
  protected readonly merchants = signal<MerchantDirectory>(new Map());
  protected readonly merchantOptions = computed(() =>
    [...this.merchants().values()].sort((a, b) => a.businessName.localeCompare(b.businessName)),
  );
  protected readonly applied = signal<DeliveryFilters>({});
  protected readonly hasFilters = computed(() => {
    const applied = this.applied();
    return !!(applied.status || applied.merchantId || applied.eventType);
  });
  protected readonly countLabel = computed(() => {
    const page = this.result();
    return page ? plural(page.totalElements, 'delivery', 'deliveries') : '';
  });
  protected readonly rows = computed(() => {
    const merchants = this.merchants();
    return (this.result()?.content ?? []).map((delivery) => ({
      delivery,
      event: webhookEventLabel(delivery.eventType),
      merchant: merchantName(merchants, delivery.merchantId),
    }));
  });

  private readonly confirm = viewChild.required(ConfirmDialog);
  private readonly detail = viewChild.required(DeliveryDetailDialog);
  private readonly api = inject(WebhookAdminApi);
  private readonly merchantApi = inject(MerchantAdminApi);
  private readonly toasts = inject(ToastService);
  private pageIndex = 0;
  private request: Subscription | null = null;

  constructor() {
    const merchantRequest = this.merchantApi.list({ page: 0, size: MERCHANT_LOOKUP_SIZE }).subscribe({
      next: (page) => this.merchants.set(new Map(page.content.map((m) => [m.id, m]))),
      // Names are a nicety: without them the deliveries still load and read "A business".
      error: () => this.merchants.set(new Map()),
    });
    inject(DestroyRef).onDestroy(() => {
      merchantRequest.unsubscribe();
      this.request?.unsubscribe();
    });
    this.load();
  }

  protected applyFilters(): void {
    const value = this.filters.getRawValue();
    this.applied.set({
      status: value.status || null,
      merchantId: value.merchantId.trim() || null,
      eventType: value.eventType.trim() || null,
    });
    this.pageIndex = 0;
    this.load();
  }

  protected resetFilters(): void {
    this.filters.reset();
    this.applied.set({});
    this.pageIndex = 0;
    this.load();
  }

  protected goToPage(page: number): void {
    this.pageIndex = page;
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api
      .list({ ...this.applied(), page: this.pageIndex, size: DELIVERY_PAGE_SIZE })
      .subscribe({
        next: (page) => {
          this.result.set(page);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(toAppError(error));
          this.loading.set(false);
        },
      });
  }

  protected openDetail(delivery: WebhookDelivery, trigger: HTMLElement | null = null): void {
    this.detail().open(delivery, merchantName(this.merchants(), delivery.merchantId), trigger);
  }

  /** Mouse convenience: a click anywhere on a row opens it, except on the row's own buttons. */
  protected onRowClick(event: MouseEvent, delivery: WebhookDelivery): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, select, input')) {
      return;
    }
    this.openDetail(delivery);
  }

  /** Asks for confirmation, then queues the delivery again. */
  protected async replay(delivery: WebhookDelivery): Promise<void> {
    if (this.replaying().has(delivery.id)) {
      return;
    }
    const business = merchantName(this.merchants(), delivery.merchantId);
    const confirmed = await this.confirm().ask({
      title: 'Replay this webhook delivery?',
      message:
        `SwiftDrop will send the "${webhookEventLabel(delivery.eventType)}" update to ${business} again. ` +
        'Their system may receive it twice, which it should handle without harm.',
      confirmLabel: 'Replay delivery',
    });
    if (!confirmed) {
      return;
    }
    this.setReplaying(delivery.id, true);
    this.api.replay(delivery.id).subscribe({
      next: (updated) => {
        this.setReplaying(delivery.id, false);
        this.replaceRow(updated);
        this.detail().update(updated);
        this.toasts.success(
          `Replay queued. The delivery is now ${statusPresentation(updated.status).label.toLowerCase()}.`,
        );
      },
      error: (error: unknown) => {
        this.setReplaying(delivery.id, false);
        this.toasts.error(toAppError(error).message);
      },
    });
  }

  private replaceRow(updated: WebhookDelivery): void {
    this.result.update((page) =>
      page
        ? {
            ...page,
            content: page.content.map((row) => (row.id === updated.id ? updated : row)),
          }
        : page,
    );
  }

  private setReplaying(id: string, busy: boolean): void {
    this.replaying.update((current) => {
      const next = new Set(current);
      if (busy) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }
}
