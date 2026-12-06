import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { PricingApi } from '../../core/api/pricing.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { DiscountType, PromoCode } from '../../core/models/pricing.model';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { FieldControl, FormField } from '../../shared/ui/form-field/form-field';
import { Icon } from '../../shared/ui/icon/icon';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { plural } from '../../shared/util/format';
import { dayBefore, endAfterStart, endBeforeStartMessage, formatDay, today } from './date-range';
import {
  discountLabel,
  lkr,
  promoStatus,
  statusView,
  usageLabel,
  validityLines,
} from './pricing-format';
import { applyServerErrors, focusFirstProblem } from './server-errors';

/** Largest amount the Pricing service accepts (NUMERIC with two decimals). */
const MAX_FEE = 99_999_999.99;
const MAX_PERCENT = 100;
const MAX_USES = 2_147_483_647;

/**
 * Admin: promo codes. Estimates check a code but never use it up; uses are counted at booking.
 * Codes are case-insensitive (the server stores them in capitals).
 */
@Component({
  selector: 'app-promo-codes-page',
  imports: [
    ReactiveFormsModule,
    ConfirmDialog,
    EmptyState,
    ErrorAlert,
    FieldControl,
    FormField,
    Icon,
    TableSkeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './promo-codes.page.html',
  styleUrls: ['../console-page.css', '../../shared/ui/dialog.css', './admin.css'],
})
export class PromoCodesPage {
  private readonly api = inject(PricingApi);
  private readonly toast = inject(ToastService);
  private readonly injector = inject(Injector);
  private readonly confirm = viewChild.required(ConfirmDialog);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('formDialog');
  private returnFocusTo: HTMLElement | null = null;

  protected readonly lkr = lkr;
  protected readonly discountLabel = discountLabel;
  protected readonly usageLabel = usageLabel;
  protected readonly validityLines = validityLines;
  protected readonly statusView = statusView;

  protected readonly promos = signal<PromoCode[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<AppError | null>(null);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<AppError | null>(null);
  protected readonly editing = signal<PromoCode | null>(null);
  private readonly day = signal(today());

  protected readonly rows = computed(() => {
    const day = this.day();
    return this.promos()
      .map((promo) => ({ promo, status: promoStatus(promo, day) }))
      .sort((a, b) => a.promo.code.localeCompare(b.promo.code));
  });

  protected readonly countLabel = computed(() => {
    const rows = this.rows();
    if (rows.length === 0) {
      return '';
    }
    const active = rows.filter((row) => row.status === 'active').length;
    return `${plural(rows.length, 'code')}, ${active.toLocaleString('en-US')} active`;
  });

  protected readonly form = new FormGroup(
    {
      code: new FormControl('', {
        nonNullable: true,
        validators: [
          Validators.required,
          Validators.maxLength(30),
          Validators.pattern(/^[A-Za-z0-9_-]+$/),
        ],
      }),
      discountType: new FormControl<DiscountType>('PERCENT', { nonNullable: true }),
      discountValue: new FormControl<number | null>(null, {
        validators: discountValidators('PERCENT'),
      }),
      minOrderValue: new FormControl<number | null>(0, {
        validators: [Validators.required, Validators.min(0), Validators.max(MAX_FEE)],
      }),
      maxUses: new FormControl<number | null>(null, {
        validators: [Validators.min(1), Validators.max(MAX_USES), Validators.pattern(/^\d*$/)],
      }),
      validFrom: new FormControl(today(), { nonNullable: true, validators: Validators.required }),
      validTo: new FormControl('', { nonNullable: true }),
    },
    { validators: endAfterStart },
  );

  private readonly formValue = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  private readonly formStatus = toSignal(this.form.statusChanges, { initialValue: this.form.status });

  protected readonly isPercent = computed(() => this.formValue().discountType !== 'FLAT');

  protected readonly codeMessages = {
    required: 'Enter the code customers will type, for example WELCOME10.',
    pattern: 'Use letters, numbers, - or _ only, with no spaces.',
    maxlength: 'Keep the code to 30 characters or fewer.',
  };
  protected readonly discountMessages = computed(() =>
    this.isPercent()
      ? {
          required: 'Enter the percentage off, for example 10.',
          min: 'Enter a percentage above 0.',
          max: 'Enter 100 or less; a discount cannot be more than the whole fare.',
        }
      : {
          required: 'Enter the amount off in LKR, for example 200.',
          min: 'Enter an amount above LKR 0.',
          max: 'Enter an amount below LKR 100,000,000.',
        },
  );
  protected readonly minimumMessages = {
    required: 'Enter the smallest fare the code works on, or 0 for any fare.',
    min: 'Enter 0 or more.',
    max: 'Enter an amount below LKR 100,000,000.',
  };
  protected readonly usesMessages = {
    min: 'Enter 1 or more, or leave empty for no limit.',
    max: 'Enter a smaller number, or leave empty for no limit.',
    pattern: 'Use a whole number, for example 100.',
  };
  protected readonly startMessages = { required: 'Choose the first day the code works.' };

  protected readonly rangeError = computed(() => {
    this.formValue();
    this.formStatus();
    return this.form.controls.validTo.touched && this.form.hasError('endBeforeStart')
      ? endBeforeStartMessage(this.form.controls.validFrom.value)
      : null;
  });

  /** One sentence that says what the code does, from the form values; null until they are valid. */
  protected readonly effect = computed(() => {
    const value = this.formValue();
    this.formStatus();
    const controls = this.form.controls;
    if (
      controls.discountValue.invalid ||
      controls.minOrderValue.invalid ||
      controls.maxUses.invalid ||
      controls.validFrom.invalid ||
      this.form.hasError('endBeforeStart')
    ) {
      return null;
    }
    const code = (value.code ?? '').trim().toUpperCase() || 'This code';
    const discount = discountLabel(value.discountType ?? 'PERCENT', Number(value.discountValue));
    const minimum = Number(value.minOrderValue ?? 0);
    const fares = minimum > 0 ? `fares of ${lkr(minimum)} or more` : 'any fare';
    const maxUses = value.maxUses === null || String(value.maxUses) === '' ? null : Number(value.maxUses);
    const uses = maxUses === null ? 'with no limit on uses' : `for the first ${plural(maxUses, 'booking')}`;
    const period = value.validTo
      ? `from ${formatDay(value.validFrom)} to ${formatDay(dayBefore(value.validTo))}`
      : `from ${formatDay(value.validFrom)}, with no end date`;
    return `${code} takes ${discount} ${fares}, ${uses}, ${period}.`;
  });

  constructor() {
    this.load();
    // A percentage cannot exceed 100; a fixed LKR amount can be larger.
    this.form.controls.discountType.valueChanges.pipe(takeUntilDestroyed()).subscribe((type) => {
      const value = this.form.controls.discountValue;
      value.setValidators(discountValidators(type));
      value.updateValueAndValidity();
    });
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.day.set(today());
    this.api.all<PromoCode>('promo-codes').subscribe({
      next: (promos) => {
        this.promos.set(promos);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.loadError.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }

  protected openNew(trigger: HTMLElement | null = null): void {
    this.editing.set(null);
    this.form.reset({
      code: '',
      discountType: 'PERCENT',
      discountValue: null,
      minOrderValue: 0,
      maxUses: null,
      validFrom: today(),
      validTo: '',
    });
    this.showDialog(trigger);
  }

  protected edit(promo: PromoCode, trigger: HTMLElement | null = null): void {
    this.editing.set(promo);
    this.form.reset({ ...promo, validTo: promo.validTo ?? '' });
    this.showDialog(trigger);
  }

  protected closeDialog(): void {
    this.dialog().nativeElement.close();
  }

  /** Fires for every way the dialog closes, including Escape. */
  protected onDialogClosed(): void {
    this.editing.set(null);
    this.saveError.set(null);
    this.returnFocusTo?.focus();
    this.returnFocusTo = null;
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstProblem(this.dialog().nativeElement, this.injector);
      return;
    }
    const value = this.form.getRawValue();
    this.saving.set(true);
    this.saveError.set(null);
    this.api
      .savePromoCode(
        {
          code: value.code.trim(),
          discountType: value.discountType,
          discountValue: Number(value.discountValue),
          minOrderValue: Number(value.minOrderValue),
          maxUses:
            value.maxUses === null || String(value.maxUses) === '' ? null : Number(value.maxUses),
          validFrom: value.validFrom,
          validTo: value.validTo || null,
        },
        this.editing()?.id,
      )
      .subscribe({
        next: (promo) => {
          this.saving.set(false);
          this.toast.success(`Promo code ${promo.code} saved.`);
          this.closeDialog();
          this.load();
        },
        error: (error: unknown) => {
          const appError = toAppError(error);
          this.saving.set(false);
          this.saveError.set(appError);
          applyServerErrors(this.form, appError);
          focusFirstProblem(this.dialog().nativeElement, this.injector);
        },
      });
  }

  protected async deactivate(promo: PromoCode): Promise<void> {
    const confirmed = await this.confirm().ask({
      title: `Deactivate ${promo.code}?`,
      message:
        `Customers who enter ${promo.code} will be told it is not valid, at checkout and when they check a price. ` +
        'Bookings that already used it keep their discount.',
      confirmLabel: 'Deactivate code',
      cancelLabel: 'Keep code',
      danger: true,
    });
    if (!confirmed) {
      return;
    }
    this.api.deactivate('promo-codes', promo.id).subscribe({
      next: () => {
        this.toast.success(`Promo code ${promo.code} deactivated.`);
        this.load();
      },
      error: (error: unknown) =>
        this.toast.error(`We could not deactivate ${promo.code}. ${toAppError(error).message}`),
    });
  }

  private showDialog(trigger: HTMLElement | null): void {
    this.saveError.set(null);
    this.returnFocusTo = trigger;
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
    dialog.querySelector<HTMLElement>('input, select, textarea')?.focus();
  }
}

function discountValidators(type: DiscountType) {
  return [
    Validators.required,
    Validators.min(0.01),
    Validators.max(type === 'PERCENT' ? MAX_PERCENT : MAX_FEE),
  ];
}
