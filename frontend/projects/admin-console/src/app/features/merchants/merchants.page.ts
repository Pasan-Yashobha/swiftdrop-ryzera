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
import { Observable, Subscription } from 'rxjs';
import { MerchantAdminApi } from '../../core/api/merchant-admin.api';
import { AppError, toAppError } from '../../core/http/app-error';
import {
  AdminMerchant,
  MERCHANT_STATUSES,
  MerchantFilters,
  MerchantStatus,
} from '../../core/models/merchant.model';
import { PageResponse } from '../../core/models/page.model';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Pagination } from '../../shared/ui/pagination/pagination';
import { ReasonDialog } from '../../shared/ui/reason-dialog/reason-dialog';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { StatusBadge } from '../../shared/ui/status-badge/status-badge';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { formatDate, formatPhone, plural } from '../../shared/util/format';
import { MerchantDetailDialog, MerchantDecisionRequest } from './merchant-detail-dialog';

/** Words for the status filter: the list is both the applications queue and the merchant accounts. */
const STATUS_FILTER_LABELS: Readonly<Record<MerchantStatus, string>> = {
  PENDING: 'Pending (applications)',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  SUSPENDED: 'Suspended',
};

export const MERCHANT_PAGE_SIZE = 20;

/**
 * Admin: merchant review. Lists the merchants (Merchant service) with a status filter and a search, and lets an
 * admin approve, reject, suspend or reinstate them. Rejecting and suspending need a written reason.
 */
@Component({
  selector: 'app-merchants-page',
  imports: [
    ReactiveFormsModule,
    ConfirmDialog,
    EmptyState,
    ErrorAlert,
    MerchantDetailDialog,
    Pagination,
    ReasonDialog,
    StatusBadge,
    TableSkeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './merchants.page.html',
  styleUrls: ['../console-page.css', './merchants.page.css'],
})
export class MerchantsPage {
  protected readonly statuses = MERCHANT_STATUSES;
  protected readonly statusLabels = STATUS_FILTER_LABELS;
  protected readonly date = formatDate;
  protected readonly phone = formatPhone;

  protected readonly filters = new FormGroup({
    status: new FormControl<MerchantStatus | ''>('', { nonNullable: true }),
    search: new FormControl('', { nonNullable: true }),
  });

  protected readonly result = signal<PageResponse<AdminMerchant> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);
  /** Ids of the rows with a decision in flight. */
  protected readonly deciding = signal<ReadonlySet<string>>(new Set());

  private readonly api = inject(MerchantAdminApi);
  private readonly toasts = inject(ToastService);
  private readonly confirm = viewChild.required(ConfirmDialog);
  private readonly reasonDialog = viewChild.required(ReasonDialog);
  private readonly detail = viewChild.required(MerchantDetailDialog);
  /** Filters behind the list on screen. */
  protected readonly applied = signal<MerchantFilters>({});
  protected readonly hasFilters = computed(() => !!this.applied().status || !!this.applied().search);
  protected readonly countLabel = computed(() => {
    const page = this.result();
    if (!page) {
      return '';
    }
    const total = plural(page.totalElements, 'merchant');
    return this.hasFilters() ? `${total} match these filters` : total;
  });
  /** Whether the merchant open in the detail dialog has a decision in flight. */
  protected readonly detailBusy = computed(() => {
    const open = this.openMerchantId();
    return open !== null && this.deciding().has(open);
  });
  private readonly openMerchantId = signal<string | null>(null);
  private pageIndex = 0;
  private request: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
    this.load();
  }

  protected applyFilters(): void {
    const value = this.filters.getRawValue();
    this.applied.set({ status: value.status || null, search: value.search.trim() || null });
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
      .list({ ...this.applied(), page: this.pageIndex, size: MERCHANT_PAGE_SIZE })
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

  /** Shows the merchant's business details, with the decisions its status allows. */
  protected openDetail(merchant: AdminMerchant, trigger: HTMLElement | null = null): void {
    this.openMerchantId.set(merchant.id);
    this.detail().open(merchant, trigger);
  }

  /** A decision asked for from the detail dialog: the same confirmations as the buttons in the list. */
  protected onDetailDecision({ merchant, decision }: MerchantDecisionRequest): void {
    switch (decision) {
      case 'approve':
        void this.approve(merchant);
        break;
      case 'reject':
        void this.reject(merchant);
        break;
      case 'suspend':
        void this.suspend(merchant);
        break;
      case 'reinstate':
        void this.reinstate(merchant);
        break;
    }
  }

  protected async approve(merchant: AdminMerchant): Promise<void> {
    const confirmed = await this.confirm().ask({
      title: `Approve ${merchant.businessName}?`,
      message: 'They can create API keys and send orders straight away. We email the contact address.',
      confirmLabel: 'Approve',
    });
    if (confirmed) {
      this.decide(merchant, this.api.approve(merchant.id), `${merchant.businessName} was approved.`);
    }
  }

  protected async reinstate(merchant: AdminMerchant): Promise<void> {
    const confirmed = await this.confirm().ask({
      title: `Reinstate ${merchant.businessName}?`,
      message: 'They are approved again and can use their API keys and send orders.',
      confirmLabel: 'Reinstate',
    });
    if (confirmed) {
      this.decide(
        merchant,
        this.api.reinstate(merchant.id),
        `${merchant.businessName} was reinstated.`,
      );
    }
  }

  protected async reject(merchant: AdminMerchant): Promise<void> {
    const reason = await this.reasonDialog().ask({
      title: `Reject ${merchant.businessName}?`,
      message: 'The application is closed. They can correct it and apply again.',
      label: 'Reason for rejecting',
      hint: 'The merchant sees this reason.',
      placeholder: 'e.g. The business registration number could not be verified.',
      confirmLabel: 'Reject',
    });
    if (reason !== null) {
      this.decide(
        merchant,
        this.api.reject(merchant.id, reason),
        `${merchant.businessName} was rejected.`,
      );
    }
  }

  protected async suspend(merchant: AdminMerchant): Promise<void> {
    const reason = await this.reasonDialog().ask({
      title: `Suspend ${merchant.businessName}?`,
      message: 'Their API keys stop working and they cannot send orders until you reinstate them.',
      label: 'Reason for suspending',
      hint: 'The merchant sees this reason.',
      placeholder: 'e.g. Several deliveries were refused because the parcels were not packed safely.',
      confirmLabel: 'Suspend',
    });
    if (reason !== null) {
      this.decide(
        merchant,
        this.api.suspend(merchant.id, reason),
        `${merchant.businessName} was suspended.`,
      );
    }
  }

  private decide(
    merchant: AdminMerchant,
    request: Observable<AdminMerchant>,
    successMessage: string,
  ): void {
    if (this.deciding().has(merchant.id)) {
      return;
    }
    this.setDeciding(merchant.id, true);
    request.subscribe({
      next: (updated) => {
        this.setDeciding(merchant.id, false);
        this.replaceRow(updated);
        this.detail().update(updated);
        this.toasts.success(successMessage);
      },
      error: (error: unknown) => {
        this.setDeciding(merchant.id, false);
        this.toasts.error(toAppError(error).message);
      },
    });
  }

  private replaceRow(updated: AdminMerchant): void {
    this.result.update((page) =>
      page
        ? {
            ...page,
            content: page.content.map((row) => (row.id === updated.id ? updated : row)),
          }
        : page,
    );
  }

  private setDeciding(id: string, busy: boolean): void {
    this.deciding.update((current) => {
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
