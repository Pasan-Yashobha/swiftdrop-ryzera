import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { NotificationAdminApi } from '../../core/api/notification-admin.api';
import { AppError, toAppError } from '../../core/http/app-error';
import {
  NOTIFICATION_CHANNELS,
  NotificationChannel,
  NotificationLog,
  NotificationLogFilters,
  NotificationStatus,
} from '../../core/models/notification.model';
import { PageResponse } from '../../core/models/page.model';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Icon } from '../../shared/ui/icon/icon';
import { Pagination } from '../../shared/ui/pagination/pagination';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { TechnicalDetails, TechnicalItem } from '../../shared/ui/technical-details/technical-details';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { dateRangeValidator, endOfDayUtc, startOfDayUtc } from '../../shared/util/date-range';
import { formatDateTime, plural } from '../../shared/util/format';
import {
  channelLabel,
  EVENT_TYPE_OPTIONS,
  eventLabel,
  failureReason,
  outcomeOf,
  STATUS_OPTIONS,
} from './notification-labels';

export const NOTIFICATION_PAGE_SIZE = 20;

/** The message log: filters, a paged table, a details dialog and Send again for messages that were not sent. */
@Component({
  selector: 'app-notification-logs',
  imports: [ReactiveFormsModule, Pagination, ErrorAlert, EmptyState, TableSkeleton, Icon, TechnicalDetails],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notification-logs.html',
  styleUrls: ['../console-page.css', '../../shared/ui/dialog.css', './notifications.css'],
})
export class NotificationLogs {
  protected readonly statuses = STATUS_OPTIONS;
  protected readonly channels = NOTIFICATION_CHANNELS;
  protected readonly eventTypes = EVENT_TYPE_OPTIONS;
  protected readonly channelLabel = channelLabel;
  protected readonly eventLabel = eventLabel;
  protected readonly outcome = outcomeOf;
  protected readonly reason = failureReason;
  protected readonly dateTime = formatDateTime;

  protected readonly filters = new FormGroup(
    {
      status: new FormControl<NotificationStatus | ''>('', { nonNullable: true }),
      channel: new FormControl<NotificationChannel | ''>('', { nonNullable: true }),
      eventType: new FormControl('', { nonNullable: true }),
      from: new FormControl('', { nonNullable: true }),
      to: new FormControl('', { nonNullable: true }),
    },
    { validators: dateRangeValidator() },
  );

  protected readonly result = signal<PageResponse<NotificationLog> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);
  protected readonly dateRangeError = signal(false);
  /** Ids of the rows with a resend in flight. */
  protected readonly resending = signal<ReadonlySet<string>>(new Set());
  protected readonly applied = signal<NotificationLogFilters>({});
  protected readonly hasFilters = computed(() => Object.values(this.applied()).some((value) => !!value));
  protected readonly countLabel = computed(() => {
    const page = this.result();
    if (!page) {
      return '';
    }
    const total = plural(page.totalElements, 'message');
    return this.hasFilters() ? `${total} match these filters` : total;
  });

  /** The message shown in the details dialog. */
  protected readonly selected = signal<NotificationLog | null>(null);
  protected readonly selectedTechnical = computed<TechnicalItem[]>(() => {
    const log = this.selected();
    return log
      ? [
          { label: 'Message reference', value: log.id },
          { label: 'Event reference', value: log.eventId },
        ]
      : [];
  });

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('detailDialog');
  private readonly api = inject(NotificationAdminApi);
  private readonly toasts = inject(ToastService);
  private pageIndex = 0;
  private request: Subscription | null = null;
  private returnFocusTo: HTMLElement | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
    this.load();
  }

  protected applyFilters(): void {
    if (this.filters.invalid) {
      this.filters.markAllAsTouched();
      this.dateRangeError.set(this.filters.hasError('dateRange'));
      return;
    }
    this.dateRangeError.set(false);
    const value = this.filters.getRawValue();
    this.applied.set({
      status: value.status || null,
      channel: value.channel || null,
      eventType: value.eventType.trim() || null,
      from: startOfDayUtc(value.from),
      to: endOfDayUtc(value.to),
    });
    this.pageIndex = 0;
    this.load();
  }

  protected resetFilters(): void {
    this.filters.reset();
    this.dateRangeError.set(false);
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
      .list({ ...this.applied(), page: this.pageIndex, size: NOTIFICATION_PAGE_SIZE })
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

  protected openDetail(log: NotificationLog, trigger: HTMLElement | null = null): void {
    this.returnFocusTo = trigger;
    this.selected.set(log);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  protected closeDetail(): void {
    this.dialog().nativeElement.close();
  }

  /** Fires for every way the dialog closes, including Escape. */
  protected onDetailClosed(): void {
    this.selected.set(null);
    this.returnFocusTo?.focus();
    this.returnFocusTo = null;
  }

  /** Mouse convenience: a click anywhere on a row opens it, except on the row's own buttons. */
  protected onRowClick(event: MouseEvent, log: NotificationLog): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a')) {
      return;
    }
    this.openDetail(log);
  }

  protected resend(log: NotificationLog): void {
    if (this.resending().has(log.id)) {
      return;
    }
    this.setResending(log.id, true);
    this.api.resend(log.id).subscribe({
      next: (updated) => {
        this.setResending(log.id, false);
        this.replaceRow(updated);
        if (updated.status === 'SENT') {
          this.toasts.success(`Message to ${updated.recipient} was sent again.`);
        } else {
          this.toasts.info(`Sending again finished: ${outcomeOf(updated.status).label.toLowerCase()}.`);
        }
      },
      error: (error: unknown) => {
        this.setResending(log.id, false);
        this.toasts.error(toAppError(error).message);
      },
    });
  }

  private replaceRow(updated: NotificationLog): void {
    this.result.update((page) =>
      page
        ? {
            ...page,
            content: page.content.map((row) => (row.id === updated.id ? updated : row)),
          }
        : page,
    );
    if (this.selected()?.id === updated.id) {
      this.selected.set(updated);
    }
  }

  private setResending(id: string, busy: boolean): void {
    this.resending.update((current) => {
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
