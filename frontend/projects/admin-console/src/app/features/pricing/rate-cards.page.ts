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
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { PricingApi } from '../../core/api/pricing.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { RateCard, Zone } from '../../core/models/pricing.model';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { FieldControl, FormField } from '../../shared/ui/form-field/form-field';
import { Icon } from '../../shared/ui/icon/icon';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { plural } from '../../shared/util/format';
import { endAfterStart, endBeforeStartMessage, today } from './date-range';
import {
  expressLabel,
  kg,
  lkr,
  PeriodStatus,
  periodStatus,
  priceExample,
  SizeClass,
  statusView,
  validityLines,
} from './pricing-format';
import { applyServerErrors, focusFirstProblem } from './server-errors';

/** Largest fee the Pricing service accepts (NUMERIC with two decimals). */
export const MAX_FEE = 99_999_999.99;

export type FeeName =
  'baseFee' | 'perKgFee' | 'smallSurcharge' | 'mediumSurcharge' | 'largeSurcharge';

interface FeeField {
  name: FeeName;
  label: string;
  placeholder: string;
  hint?: string;
}

/** The parcels the form prices as an example, from a light envelope to a heavy box. */
const EXAMPLES: { weight: number; size: SizeClass; label: string }[] = [
  { weight: 0.5, size: 'small', label: 'small' },
  { weight: 2, size: 'medium', label: 'medium' },
  { weight: 5, size: 'large', label: 'large' },
];

const FEE_MESSAGES = {
  required: 'Enter an amount in LKR, or 0 if there is none.',
  min: 'Enter 0 or more; a fee cannot be negative.',
  max: 'Enter an amount below LKR 100,000,000.',
};

/**
 * Admin: rate cards. A card prices one direction between two zones for a period (start inclusive,
 * end exclusive). The server rejects overlapping periods for the same route.
 */
@Component({
  selector: 'app-rate-cards-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    ConfirmDialog,
    EmptyState,
    ErrorAlert,
    FieldControl,
    FormField,
    Icon,
    TableSkeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rate-cards.page.html',
  styleUrls: ['../console-page.css', '../../shared/ui/dialog.css', './admin.css'],
})
export class RateCardsPage {
  private readonly api = inject(PricingApi);
  private readonly toast = inject(ToastService);
  private readonly injector = inject(Injector);
  private readonly confirm = viewChild.required(ConfirmDialog);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('formDialog');
  private returnFocusTo: HTMLElement | null = null;

  protected readonly lkr = lkr;
  protected readonly expressLabel = expressLabel;
  protected readonly validityLines = validityLines;
  protected readonly statusView = statusView;

  protected readonly zones = signal<Zone[]>([]);
  protected readonly cards = signal<RateCard[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<AppError | null>(null);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<AppError | null>(null);
  protected readonly editing = signal<RateCard | null>(null);
  private readonly day = signal(today());

  protected readonly filters = new FormGroup({
    zone: new FormControl('', { nonNullable: true }),
    status: new FormControl<PeriodStatus | ''>('', { nonNullable: true }),
  });
  private readonly filterValue = toSignal(this.filters.valueChanges, {
    initialValue: this.filters.getRawValue(),
  });

  protected readonly statusOptions: { value: PeriodStatus; label: string }[] = [
    { value: 'active', label: 'Active' },
    { value: 'upcoming', label: 'Upcoming' },
    { value: 'expired', label: 'Expired' },
    { value: 'off', label: 'Switched off' },
  ];

  protected readonly sortedZones = computed(() =>
    [...this.zones()].sort((a, b) => a.name.localeCompare(b.name)),
  );

  /** New cards need active zones; an inactive zone is still listed when editing a card that uses it. */
  protected readonly zoneOptions = computed(() => {
    const card = this.editing();
    return this.sortedZones().filter(
      (zone) =>
        zone.active !== false || zone.id === card?.originZoneId || zone.id === card?.destinationZoneId,
    );
  });

  /** Cards with their route and status worked out, sorted by route and then start date. */
  protected readonly rows = computed(() => {
    const day = this.day();
    return this.cards()
      .map((card) => ({
        card,
        route: this.routeLabel(card),
        status: periodStatus(card, day),
      }))
      .sort((a, b) => a.route.localeCompare(b.route) || a.card.validFrom.localeCompare(b.card.validFrom));
  });

  protected readonly visibleRows = computed(() => {
    const { zone, status } = this.filterValue();
    return this.rows().filter(
      (row) =>
        (!zone || row.card.originZoneId === zone || row.card.destinationZoneId === zone) &&
        (!status || row.status === status),
    );
  });

  protected readonly hasFilters = computed(() => {
    const { zone, status } = this.filterValue();
    return !!zone || !!status;
  });

  protected readonly countLabel = computed(() => {
    const rows = this.rows();
    if (rows.length === 0) {
      return '';
    }
    const active = rows.filter((row) => row.status === 'active').length;
    const shown = this.visibleRows().length;
    const total = `${plural(rows.length, 'rate card')}, ${active.toLocaleString('en-US')} active`;
    return shown === rows.length ? total : `Showing ${shown} of ${total}`;
  });

  protected readonly fees: FeeField[] = [
    {
      name: 'baseFee',
      label: 'Base fare',
      placeholder: 'e.g. 250',
      hint: 'Charged on every parcel on this route.',
    },
    {
      name: 'perKgFee',
      label: 'Per kg',
      placeholder: 'e.g. 60',
      hint: 'Multiplied by the parcel weight, for example 1.5 kg.',
    },
  ];

  protected readonly surcharges: FeeField[] = [
    { name: 'smallSurcharge', label: 'Small', placeholder: 'e.g. 0' },
    { name: 'mediumSurcharge', label: 'Medium', placeholder: 'e.g. 50' },
    { name: 'largeSurcharge', label: 'Large', placeholder: 'e.g. 120' },
  ];

  protected readonly feeMessages = FEE_MESSAGES;
  protected readonly zoneMessages = { required: 'Choose a zone from the list.' };
  protected readonly expressMessages = {
    min: 'Use 1 or more; 1 means Express costs the same as Standard.',
    max: 'Use a multiplier below 1,000.',
  };
  protected readonly startMessages = { required: 'Choose the first day the card applies.' };

  protected readonly form = new FormGroup(
    {
      originZoneId: new FormControl('', { nonNullable: true, validators: Validators.required }),
      destinationZoneId: new FormControl('', {
        nonNullable: true,
        validators: Validators.required,
      }),
      baseFee: feeControl(null),
      perKgFee: feeControl(null),
      smallSurcharge: feeControl(0),
      mediumSurcharge: feeControl(0),
      largeSurcharge: feeControl(0),
      expressMultiplier: new FormControl<number | null>(null, {
        validators: [Validators.min(1), Validators.max(999.99)],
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

  /** Example prices worked out from the form; empty while a fee is missing or not valid. */
  protected readonly examples = computed(() => {
    const value = this.formValue();
    this.formStatus();
    return EXAMPLES.flatMap((example) => {
      const price = priceExample(value, example.weight, example.size);
      if (!price) {
        return [];
      }
      const express = price.express === null ? '' : `, or ${lkr(price.express)} by Express`;
      return [{ label: `${kg(example.weight)} ${example.label} parcel`, text: `${lkr(price.standard)}${express}` }];
    });
  });

  protected readonly rangeError = computed(() => {
    this.formValue();
    this.formStatus();
    const touched = this.form.controls.validTo.touched;
    return touched && this.form.hasError('endBeforeStart')
      ? endBeforeStartMessage(this.form.controls.validFrom.value)
      : null;
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.day.set(today());
    forkJoin({
      zones: this.api.all<Zone>('zones'),
      cards: this.api.all<RateCard>('rate-cards'),
    }).subscribe({
      next: ({ zones, cards }) => {
        this.zones.set(zones);
        this.cards.set(cards);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.loadError.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }

  protected zoneName(id: string): string {
    return this.zones().find((zone) => zone.id === id)?.name ?? 'Unknown zone';
  }

  protected routeLabel(card: Pick<RateCard, 'originZoneId' | 'destinationZoneId'>): string {
    return card.originZoneId === card.destinationZoneId
      ? `Within ${this.zoneName(card.originZoneId)}`
      : `${this.zoneName(card.originZoneId)} to ${this.zoneName(card.destinationZoneId)}`;
  }

  protected clearFilters(): void {
    this.filters.reset();
  }

  protected openNew(trigger: HTMLElement | null = null): void {
    this.editing.set(null);
    // Fee controls are nullable, so every one must be given a value here or it would come back empty.
    this.form.reset({
      originZoneId: '',
      destinationZoneId: '',
      baseFee: null,
      perKgFee: null,
      smallSurcharge: 0,
      mediumSurcharge: 0,
      largeSurcharge: 0,
      expressMultiplier: null,
      validFrom: today(),
      validTo: '',
    });
    this.showDialog(trigger);
  }

  protected edit(card: RateCard, trigger: HTMLElement | null = null): void {
    this.editing.set(card);
    this.form.reset({ ...card, validTo: card.validTo ?? '' });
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
      .saveRateCard(
        {
          originZoneId: value.originZoneId,
          destinationZoneId: value.destinationZoneId,
          baseFee: Number(value.baseFee),
          perKgFee: Number(value.perKgFee),
          smallSurcharge: Number(value.smallSurcharge),
          mediumSurcharge: Number(value.mediumSurcharge),
          largeSurcharge: Number(value.largeSurcharge),
          expressMultiplier:
            value.expressMultiplier === null || String(value.expressMultiplier) === ''
              ? null
              : Number(value.expressMultiplier),
          validFrom: value.validFrom,
          validTo: value.validTo || null,
        },
        this.editing()?.id,
      )
      .subscribe({
        next: (card) => {
          this.saving.set(false);
          this.toast.success(`Rate card for ${this.routeLabel(card)} saved.`);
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

  protected async deactivate(card: RateCard): Promise<void> {
    const route = this.routeLabel(card);
    const confirmed = await this.confirm().ask({
      title: `Deactivate the ${route} rate card?`,
      message:
        `Customers can no longer get a price or book ${route} on this card. Prices already quoted keep their ` +
        'amount, and you can add a new card for the same dates afterwards.',
      confirmLabel: 'Deactivate card',
      cancelLabel: 'Keep card',
      danger: true,
    });
    if (!confirmed) {
      return;
    }
    this.api.deactivate('rate-cards', card.id).subscribe({
      next: () => {
        this.toast.success(`Rate card for ${route} deactivated.`);
        this.load();
      },
      error: (error: unknown) =>
        this.toast.error(`We could not deactivate the ${route} rate card. ${toAppError(error).message}`),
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

function feeControl(initial: number | null): FormControl<number | null> {
  return new FormControl<number | null>(initial, {
    validators: [Validators.required, Validators.min(0), Validators.max(MAX_FEE)],
  });
}
