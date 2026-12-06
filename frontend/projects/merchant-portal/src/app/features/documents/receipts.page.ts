import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DocumentApi } from '../../core/api/document.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { Receipt } from '../../core/models/document.model';
import { PageInfo } from '../../core/models/page.model';
import { ItemPage } from '../../core/models/pricing.model';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { WhenPipe } from '../../shared/pipes/when.pipe';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Pagination } from '../../shared/ui/pagination/pagination';
import { Icon } from '../../shared/ui/icon/icon';
import { Skeleton } from '../../shared/ui/spinner/skeleton';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { downloadBlob } from '../../shared/util/download-file';
import { shortRef } from '../../shared/util/present';

export const RECEIPTS_PAGE_SIZE = 20;

/**
 * The signed-in customer's delivery receipts (Document service). The server returns only the
 * customer's own receipts; Admin sees every receipt in the admin console.
 */
@Component({
  selector: 'app-receipts-page',
  imports: [RouterLink, MoneyPipe, WhenPipe, EmptyState, ErrorAlert, Icon, Pagination, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './receipts.page.html',
  styleUrl: './documents.css',
})
export class ReceiptsPage {
  private readonly api = inject(DocumentApi);
  private readonly toast = inject(ToastService);

  protected readonly page = signal<ItemPage<Receipt> | null>(null);
  protected readonly loading = signal(true);
  protected readonly currentPage = signal(0);
  /** A readable document number: any UUID inside it is cut to 8 characters. */
  protected readonly ref = shortRef;
  protected readonly error = signal<AppError | null>(null);
  protected readonly downloading = signal<string | null>(null);

  protected readonly pageInfo = computed<PageInfo | null>(() => {
    const page = this.page();
    return page
      ? {
          page: page.page,
          size: page.size,
          totalElements: page.totalElements,
          totalPages: Math.max(1, Math.ceil(page.totalElements / page.size)),
        }
      : null;
  });

  constructor() {
    this.load(0);
  }

  protected load(pageNumber: number): void {
    this.currentPage.set(pageNumber);
    this.loading.set(true);
    this.error.set(null);
    this.api.receipts(pageNumber, RECEIPTS_PAGE_SIZE).subscribe({
      next: (page) => {
        this.page.set(page);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }

  protected download(receipt: Receipt): void {
    this.downloading.set(receipt.id);
    this.api.receiptPdf(receipt.id).subscribe({
      next: (pdf) => {
        downloadBlob(pdf, `receipt-${shortRef(receipt.receiptNo)}.pdf`);
        this.downloading.set(null);
      },
      error: (error: unknown) => {
        this.toast.error(toAppError(error).message);
        this.downloading.set(null);
      },
    });
  }
}
