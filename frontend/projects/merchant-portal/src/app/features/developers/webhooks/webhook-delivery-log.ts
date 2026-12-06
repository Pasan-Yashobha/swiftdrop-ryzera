import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { WebhookApi } from '../../../core/api/webhook.api';
import { AppError, toAppError } from '../../../core/http/app-error';
import { WebhookDelivery, WebhookDeliveryPage } from '../../../core/models/webhook.model';
import { WhenPipe } from '../../../shared/pipes/when.pipe';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { Pagination } from '../../../shared/ui/pagination/pagination';
import { Skeleton } from '../../../shared/ui/spinner/skeleton';
import { Icon } from '../../../shared/ui/icon/icon';
import { DeveloperError } from '../shared/developer-error';
import {
  deliveryOutcome,
  DeliveryOutcome,
  eventTitle,
  explainDeliveryError,
  formatDuration,
} from './webhook-words';

interface DeliveryRow {
  delivery: WebhookDelivery;
  event: string;
  outcome: DeliveryOutcome;
  why: string | null;
  duration: string;
}

/** Recent webhook deliveries with their outcome. The delivery log is a separate service and can be unavailable. */
@Component({
  selector: 'app-webhook-delivery-log',
  imports: [WhenPipe, EmptyState, Icon, Pagination, Skeleton, DeveloperError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './webhook-delivery-log.html',
  styleUrls: ['../shared/developers.css', './webhooks.css'],
})
export class WebhookDeliveryLog {
  protected readonly deliveries = signal<WebhookDeliveryPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);

  protected readonly rows = computed<DeliveryRow[]>(() =>
    (this.deliveries()?.content ?? []).map((delivery) => ({
      delivery,
      event: eventTitle(delivery.eventType),
      outcome: deliveryOutcome(delivery.status),
      why: delivery.status === 'DELIVERED' ? null : explainDeliveryError(delivery.error),
      duration: formatDuration(delivery.durationMs),
    })),
  );

  private readonly api = inject(WebhookApi);
  private pageIndex = 0;

  constructor() {
    this.load(0);
  }

  protected refresh(): void {
    this.load(this.pageIndex);
  }

  protected load(page: number): void {
    this.pageIndex = page;
    this.loading.set(true);
    this.error.set(null);
    this.api.deliveries(page).subscribe({
      next: (deliveries) => {
        this.deliveries.set(deliveries);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }
}
