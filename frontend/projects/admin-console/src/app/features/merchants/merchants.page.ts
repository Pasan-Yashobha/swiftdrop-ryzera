import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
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
import { Spinner } from '../../shared/ui/spinner/spinner';
import { StatusBadge } from '../../shared/ui/status-badge/status-badge';
import { ToastService } from '../../shared/ui/toast/toast.service';

export const MERCHANT_PAGE_SIZE = 20;

/**
 * Admin: merchant review. Lists the merchants (Merchant service) with a status filter and a search, and lets an
 * admin approve, reject, suspend or reinstate them. Rejecting and suspending need a written reason.
 */
@Component({
  selector: 'app-merchants-page',
  imports: [
    ReactiveFormsModule,
    DatePipe,
    ConfirmDialog,
    EmptyState,
    ErrorAlert,
    Pagination,
    ReasonDialog,
    Spinner,
    StatusBadge,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './merchants.page.html',
  styleUrls: ['../route-board.css'],
})
export class MerchantsPage {
  protected readonly statuses = MERCHANT_STATUSES;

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
  private applied: MerchantFilters = {};
  private pageIndex = 0;
  private request: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
    this.load();
  }

  protected applyFilters(): void {
    const value = this.filters.getRawValue();
    this.applied = { status: value.status || null, search: value.search.trim() || null };
    this.pageIndex = 0;
    this.load();
  }

  protected resetFilters(): void {
    this.filters.reset();
    this.applied = {};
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
      .list({ ...this.applied, page: this.pageIndex, size: MERCHANT_PAGE_SIZE })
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

  protected async approve(merchant: AdminMerchant): Promise<void> {
    const confirmed = await this.confirm().ask({
      title: `Approve ${merchant.businessName}?`,
      message: 'The merchant can create API keys and send orders straight away.',
      confirmLabel: 'Approve',
    });
    if (confirmed) {
      this.decide(merchant, this.api.approve(merchant.id), `${merchant.businessName} was approved.`);
    }
  }

  protected async reinstate(merchant: AdminMerchant): Promise<void> {
    const confirmed = await this.confirm().ask({
      title: `Reinstate ${merchant.businessName}?`,
      message: 'The merchant is approved again and can use its API keys and send orders.',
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
      message: 'The merchant sees the reason and can correct the application and apply again.',
      label: 'Reason for rejecting',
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
      message: 'The merchant cannot use its API keys or send orders until it is reinstated.',
      label: 'Reason for suspending',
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
