import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DocumentApi } from '../../core/api/document.api';
import { APP_CONFIG } from '../../core/config/app-config';
import { AppError, toAppError } from '../../core/http/app-error';
import { Receipt } from '../../core/models/document.model';
import { PageInfo } from '../../core/models/page.model';
import { ItemPage } from '../../core/models/pricing.model';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { FieldControl, FormField } from '../../shared/ui/form-field/form-field';
import { Icon } from '../../shared/ui/icon/icon';
import { Pagination } from '../../shared/ui/pagination/pagination';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { TechnicalDetails } from '../../shared/ui/technical-details/technical-details';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { dateRangeValidator } from '../../shared/util/date-range';
import { downloadBlob } from '../../shared/util/download-file';
import { formatDateTime, plural } from '../../shared/util/format';
import { generateId } from '../../shared/util/id';
import { documentNumber, downloadFailedMessage, searchKey } from './document-format';

export const RECEIPTS_PAGE_SIZE = 20;

type AmountName = 'baseAmount' | 'weightAmount' | 'sizeAmount' | 'expressAmount' | 'discountAmount';

/** The server accepts up to 14 integer digits; a whole-number limit keeps the value exact in JavaScript. */
const MAX_AMOUNT = 99_999_999_999_999;

/**
 * Admin: every delivery receipt (Document service). In development builds the Admin can also
 * create a test receipt in place of the delivered event.
 */
@Component({
  selector: 'app-receipts-page',
  imports: [
    ReactiveFormsModule,
    MoneyPipe,
    EmptyState,
    ErrorAlert,
    FieldControl,
    FormField,
    Icon,
    Pagination,
    TableSkeleton,
    TechnicalDetails,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './receipts.page.html',
  styleUrls: ['../console-page.css', '../../shared/ui/dialog.css', './documents.css'],
})
export class ReceiptsPage {
  private readonly api = inject(DocumentApi);
  private readonly toast = inject(ToastService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('detailDialog');
  private returnFocusTo: HTMLElement | null = null;
  /** The test form calls development-only endpoints, so production builds hide it. */
  protected readonly showTestForm = !inject(APP_CONFIG).production;

  protected readonly number = documentNumber;
  protected readonly dateTime = formatDateTime;

  protected readonly page = signal<ItemPage<Receipt> | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<AppError | null>(null);
  protected readonly downloading = signal<string | null>(null);
  protected readonly selected = signal<Receipt | null>(null);
  protected readonly creating = signal(false);
  protected readonly createError = signal<AppError | null>(null);

  protected readonly filters = new FormGroup(
    {
      search: new FormControl('', { nonNullable: true }),
      from: new FormControl('', { nonNullable: true }),
      to: new FormControl('', { nonNullable: true }),
    },
    { validators: dateRangeValidator() },
  );
  private readonly filterValue = toSignal(this.filters.valueChanges, {
    initialValue: this.filters.getRawValue(),
  });

  protected readonly hasFilters = computed(() => {
    const { search, from, to } = this.filterValue();
    return !!(search?.trim() || from || to);
  });

  protected readonly rangeInvalid = computed(() => {
    const { from, to } = this.filterValue();
    return !!from && !!to && from > to;
  });

  /** The receipts of the loaded page that match the search and the delivery dates. */
  protected readonly visible = computed(() => {
    const items = this.page()?.items ?? [];
    const { search, from, to } = this.filterValue();
    const key = searchKey(search);
    const range = this.rangeInvalid() ? { from: '', to: '' } : { from: from ?? '', to: to ?? '' };
    return items.filter((receipt) => {
      if (
        key &&
        !searchKey(receipt.receiptNo).includes(key) &&
        !searchKey(documentNumber(receipt.receiptNo)).includes(key) &&
        !searchKey(receipt.trackingNumber).includes(key)
      ) {
        return false;
      }
      const day = localDay(receipt.deliveredAt);
      return (!range.from || day >= range.from) && (!range.to || day <= range.to);
    });
  });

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

  protected readonly countLabel = computed(() => {
    const page = this.page();
    if (!page || page.totalElements === 0) {
      return '';
    }
    const total = plural(page.totalElements, 'receipt');
    return this.hasFilters()
      ? `${plural(this.visible().length, 'match', 'matches')} on this page, ${total} in all`
      : total;
  });

  protected readonly amountFields: { name: AmountName; label: string; placeholder: string }[] = [
    { name: 'baseAmount', label: 'Base fare', placeholder: 'e.g. 300' },
    { name: 'weightAmount', label: 'Weight charge', placeholder: 'e.g. 200' },
    { name: 'sizeAmount', label: 'Size surcharge', placeholder: 'e.g. 50' },
    { name: 'expressAmount', label: 'Express charge', placeholder: 'e.g. 0' },
    { name: 'discountAmount', label: 'Discount', placeholder: 'e.g. 0' },
  ];

  protected readonly amountMessages = {
    required: 'Enter an amount in LKR, or 0.',
    min: 'Enter 0 or more.',
    max: 'Enter a smaller amount.',
  };
  protected readonly trackingMessages = {
    required: 'Enter a tracking number, for example SD-1234-5678.',
    pattern: 'Use letters, numbers, - or _ only.',
  };
  protected readonly customerMessages = { required: 'Paste the customer account reference.' };

  protected readonly testForm = new FormGroup({
    customerId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(255)],
    }),
    trackingNumber: new FormControl(sampleTrackingNumber(), {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.maxLength(60),
        Validators.pattern(/^[A-Za-z0-9_-]+$/),
      ],
    }),
    baseAmount: amountControl(300),
    weightAmount: amountControl(200),
    sizeAmount: amountControl(50),
    expressAmount: amountControl(0),
    discountAmount: amountControl(0),
  });

  constructor() {
    this.load(0);
  }

  protected load(pageNumber: number): void {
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

  protected clearFilters(): void {
    this.filters.reset();
  }

  protected download(receipt: Receipt): void {
    if (this.downloading()) {
      return;
    }
    this.downloading.set(receipt.id);
    this.api.receiptPdf(receipt.id).subscribe({
      next: (pdf) => {
        downloadBlob(pdf, `receipt-${documentNumber(receipt.receiptNo)}.pdf`);
        this.downloading.set(null);
      },
      error: (error: unknown) => {
        this.toast.error(
          downloadFailedMessage('receipt', documentNumber(receipt.receiptNo), toAppError(error).status),
        );
        this.downloading.set(null);
      },
    });
  }

  protected open(receipt: Receipt, trigger: HTMLElement | null = null): void {
    this.returnFocusTo = trigger;
    this.selected.set(receipt);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  protected closeDetail(): void {
    this.dialog().nativeElement.close();
  }

  protected onDetailClosed(): void {
    this.selected.set(null);
    this.returnFocusTo?.focus();
    this.returnFocusTo = null;
  }

  /** The total is derived from the charges, so it always passes the server's consistency check. */
  protected total(): number {
    const value = this.testForm.getRawValue();
    const cents = (name: AmountName) => Math.round(Number(value[name] ?? 0) * 100);
    return (
      (cents('baseAmount') +
        cents('weightAmount') +
        cents('sizeAmount') +
        cents('expressAmount') -
        cents('discountAmount')) /
      100
    );
  }

  protected createTestReceipt(): void {
    if (this.testForm.invalid || this.total() < 0) {
      this.testForm.markAllAsTouched();
      return;
    }
    const value = this.testForm.getRawValue();
    this.creating.set(true);
    this.createError.set(null);
    this.api
      .createTestReceipt({
        parcelId: generateId(),
        customerId: value.customerId.trim(),
        trackingNumber: value.trackingNumber,
        deliveredAt: new Date(Date.now() - 60_000).toISOString(),
        baseAmount: Number(value.baseAmount),
        weightAmount: Number(value.weightAmount),
        sizeAmount: Number(value.sizeAmount),
        expressAmount: Number(value.expressAmount),
        discountAmount: Number(value.discountAmount),
        totalAmount: this.total(),
      })
      .subscribe({
        next: (receipt) => {
          this.creating.set(false);
          this.toast.success(`Receipt ${documentNumber(receipt.receiptNo)} created.`);
          this.testForm.controls.trackingNumber.setValue(sampleTrackingNumber());
          this.load(0);
        },
        error: (error: unknown) => {
          this.creating.set(false);
          this.createError.set(toAppError(error));
        },
      });
  }
}

/** The local calendar day of an instant, as yyyy-mm-dd (compares with a date input's value). */
function localDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function amountControl(initial: number): FormControl<number | null> {
  return new FormControl<number | null>(initial, {
    validators: [Validators.required, Validators.min(0), Validators.max(MAX_AMOUNT)],
  });
}

function sampleTrackingNumber(): string {
  const part = () => Math.floor(1000 + Math.random() * 9000);
  return `SD-${part()}-${part()}`;
}
