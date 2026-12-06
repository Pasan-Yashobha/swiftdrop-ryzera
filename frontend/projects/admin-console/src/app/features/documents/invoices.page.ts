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
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Subscription } from 'rxjs';
import { DocumentApi } from '../../core/api/document.api';
import { APP_CONFIG } from '../../core/config/app-config';
import { AppError, toAppError } from '../../core/http/app-error';
import { Invoice, InvoiceDetail } from '../../core/models/document.model';
import { PageInfo } from '../../core/models/page.model';
import { ItemPage } from '../../core/models/pricing.model';
import { notBlank } from '../../shared/forms/validators';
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
import { documentNumber, downloadFailedMessage, periodLabel, searchKey } from './document-format';

export const INVOICES_PAGE_SIZE = 20;
/** The Document service accepts up to 500 lines; the test form keeps it smaller. */
export const MAX_TEST_LINES = 50;
const MAX_LINE_AMOUNT = 9_999_999_999.99;

type LineGroup = FormGroup<{
  parcelId: FormControl<string>;
  trackingNumber: FormControl<string>;
  description: FormControl<string>;
  amount: FormControl<number | null>;
}>;

/** The billing period must not end before it starts. */
function periodInOrder(group: AbstractControl): ValidationErrors | null {
  const start = group.get('periodStart')?.value as string;
  const end = group.get('periodEnd')?.value as string;
  return start && end && end < start ? { periodOrder: true } : null;
}

/**
 * Admin: every merchant invoice (Document service). In development builds the Admin can also
 * create a test invoice from billing lines. The server adds up the total.
 */
@Component({
  selector: 'app-invoices-page',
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
  templateUrl: './invoices.page.html',
  styleUrls: ['../console-page.css', '../../shared/ui/dialog.css', './documents.css'],
})
export class InvoicesPage {
  private readonly api = inject(DocumentApi);
  private readonly toast = inject(ToastService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('detailDialog');
  private returnFocusTo: HTMLElement | null = null;
  private detailRequest: Subscription | null = null;
  /** The test form calls development-only endpoints, so production builds hide it. */
  protected readonly showTestForm = !inject(APP_CONFIG).production;
  protected readonly maxLines = MAX_TEST_LINES;

  protected readonly number = documentNumber;
  protected readonly period = periodLabel;
  protected readonly dateTime = formatDateTime;

  protected readonly page = signal<ItemPage<Invoice> | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<AppError | null>(null);
  /** The invoice open in the dialog, its lines once they arrived, and the state of that request. */
  protected readonly selected = signal<Invoice | null>(null);
  protected readonly detail = signal<InvoiceDetail | null>(null);
  protected readonly detailError = signal<AppError | null>(null);
  protected readonly downloading = signal<string | null>(null);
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

  /** Invoices of the loaded page that match the search and whose billing period overlaps the chosen dates. */
  protected readonly visible = computed(() => {
    const items = this.page()?.items ?? [];
    const { search, from, to } = this.filterValue();
    const key = searchKey(search);
    const range = this.rangeInvalid() ? { from: '', to: '' } : { from: from ?? '', to: to ?? '' };
    return items.filter((invoice) => {
      if (
        key &&
        !searchKey(invoice.invoiceNo).includes(key) &&
        !searchKey(documentNumber(invoice.invoiceNo)).includes(key) &&
        !searchKey(invoice.merchantName).includes(key)
      ) {
        return false;
      }
      const start = invoice.periodStart.slice(0, 10);
      const end = invoice.periodEnd.slice(0, 10);
      return (!range.from || end >= range.from) && (!range.to || start <= range.to);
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
    const total = plural(page.totalElements, 'invoice');
    return this.hasFilters()
      ? `${plural(this.visible().length, 'match', 'matches')} on this page, ${total} in all`
      : total;
  });

  protected readonly merchantMessages = {
    required: 'Paste the account reference of the business owner.',
  };
  protected readonly nameMessages = { required: 'Enter the business name, for example Lanka Crafts.' };
  protected readonly trackingMessages = {
    required: 'Enter the tracking number, for example SD-1234-5678.',
    pattern: 'Use letters, numbers, - or _ only.',
  };
  protected readonly descriptionMessages = {
    required: 'Say what was delivered, for example Colombo to Kandy, Standard.',
  };
  protected readonly amountMessages = {
    required: 'Enter the amount in LKR.',
    min: 'Enter 0 or more.',
    max: 'Enter a smaller amount.',
  };

  protected readonly testForm = new FormGroup(
    {
      merchantId: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, notBlank, Validators.maxLength(255)],
      }),
      merchantName: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, notBlank, Validators.maxLength(200)],
      }),
      periodStart: new FormControl(firstOfLastMonth(), {
        nonNullable: true,
        validators: Validators.required,
      }),
      periodEnd: new FormControl(lastOfLastMonth(), {
        nonNullable: true,
        validators: Validators.required,
      }),
      lines: new FormArray<LineGroup>([]),
    },
    { validators: periodInOrder },
  );

  constructor() {
    this.resetTestForm();
    this.load(0);
  }

  protected get lines(): FormArray<LineGroup> {
    return this.testForm.controls.lines;
  }

  protected load(pageNumber: number): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.invoices(pageNumber, INVOICES_PAGE_SIZE).subscribe({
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

  /** Opens the invoice at once with what the list knows, then loads its lines. */
  protected open(invoice: Invoice, trigger: HTMLElement | null = null): void {
    this.returnFocusTo = trigger;
    this.selected.set(invoice);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
    this.loadDetail(invoice);
  }

  protected loadDetail(invoice: Invoice): void {
    this.detailRequest?.unsubscribe();
    this.detail.set(null);
    this.detailError.set(null);
    this.detailRequest = this.api.invoice(invoice.id).subscribe({
      next: (detail) => this.detail.set(detail),
      error: (error: unknown) => this.detailError.set(toAppError(error)),
    });
  }

  protected closeDetail(): void {
    this.dialog().nativeElement.close();
  }

  protected onDetailClosed(): void {
    this.detailRequest?.unsubscribe();
    this.detailRequest = null;
    this.selected.set(null);
    this.detail.set(null);
    this.detailError.set(null);
    this.returnFocusTo?.focus();
    this.returnFocusTo = null;
  }

  protected download(invoice: Invoice): void {
    if (this.downloading()) {
      return;
    }
    this.downloading.set(invoice.id);
    this.api.invoicePdf(invoice.id).subscribe({
      next: (pdf) => {
        downloadBlob(pdf, `invoice-${documentNumber(invoice.invoiceNo)}.pdf`);
        this.downloading.set(null);
      },
      error: (error: unknown) => {
        this.toast.error(
          downloadFailedMessage('invoice', documentNumber(invoice.invoiceNo), toAppError(error).status),
        );
        this.downloading.set(null);
      },
    });
  }

  /** Only a preview: the server adds the lines up itself. */
  protected total(): number {
    const cents = this.lines.controls.reduce(
      (sum, line) => sum + Math.round(Number(line.controls.amount.value ?? 0) * 100),
      0,
    );
    return cents / 100;
  }

  protected addLine(trackingNumber = '', description = '', amount: number | null = null): void {
    if (this.lines.length >= MAX_TEST_LINES) {
      return;
    }
    this.lines.push(
      new FormGroup({
        // Each billed parcel needs its own id; a parcel can be billed on one invoice only.
        parcelId: new FormControl(generateId(), { nonNullable: true }),
        trackingNumber: new FormControl(trackingNumber, {
          nonNullable: true,
          validators: [
            Validators.required,
            Validators.maxLength(60),
            Validators.pattern(/^[A-Za-z0-9_-]+$/),
          ],
        }),
        description: new FormControl(description, {
          nonNullable: true,
          validators: [Validators.required, notBlank, Validators.maxLength(120)],
        }),
        amount: new FormControl<number | null>(amount, {
          validators: [Validators.required, Validators.min(0), Validators.max(MAX_LINE_AMOUNT)],
        }),
      }),
    );
  }

  protected removeLine(index: number): void {
    this.lines.removeAt(index);
  }

  protected createTestInvoice(): void {
    if (this.testForm.invalid || this.lines.length === 0) {
      this.testForm.markAllAsTouched();
      return;
    }
    const value = this.testForm.getRawValue();
    this.creating.set(true);
    this.createError.set(null);
    this.api
      .generateInvoice({
        merchantId: value.merchantId.trim(),
        merchantName: value.merchantName.trim(),
        periodStart: value.periodStart,
        periodEnd: value.periodEnd,
        lines: value.lines.map((line) => ({
          parcelId: line.parcelId,
          trackingNumber: line.trackingNumber.trim(),
          description: line.description.trim(),
          amount: Number(line.amount),
        })),
      })
      .subscribe({
        next: (invoice) => {
          this.creating.set(false);
          this.toast.success(
            `Invoice ${documentNumber(invoice.invoiceNo)} created for ${invoice.merchantName}.`,
          );
          this.resetTestForm();
          this.load(0);
        },
        error: (error: unknown) => {
          this.creating.set(false);
          this.createError.set(toAppError(error));
        },
      });
  }

  private resetTestForm(): void {
    this.lines.clear();
    this.testForm.reset({ periodStart: firstOfLastMonth(), periodEnd: lastOfLastMonth() });
    this.addLine(sampleTracking(), 'Colombo to Kandy, Standard', 550);
    this.addLine(sampleTracking(), 'Colombo to Kandy, Express', 687.5);
  }
}

function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function firstOfLastMonth(): string {
  const now = new Date();
  return isoDay(new Date(now.getFullYear(), now.getMonth() - 1, 1));
}

function lastOfLastMonth(): string {
  const now = new Date();
  return isoDay(new Date(now.getFullYear(), now.getMonth(), 0));
}

function sampleTracking(): string {
  const part = () => Math.floor(1000 + Math.random() * 9000);
  return `SD-${part()}-${part()}`;
}
