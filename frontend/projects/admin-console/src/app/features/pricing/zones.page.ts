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
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, forkJoin, of } from 'rxjs';
import { PricingApi } from '../../core/api/pricing.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { RateCard, Zone } from '../../core/models/pricing.model';
import { notBlank } from '../../shared/forms/validators';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { FieldControl, FormField } from '../../shared/ui/form-field/form-field';
import { Icon } from '../../shared/ui/icon/icon';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { plural } from '../../shared/util/format';
import { applyServerErrors, focusFirstProblem } from './server-errors';

/** Uppercase letter first, then uppercase letters, digits, _ or - (the Pricing service's rule). */
export const ZONE_CODE_PATTERN = /^[A-Z][A-Z0-9_-]*$/;

/** Admin: delivery zones. Deactivating keeps the zone for history but stops new rate cards and estimates. */
@Component({
  selector: 'app-zones-page',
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
  templateUrl: './zones.page.html',
  styleUrls: ['../console-page.css', '../../shared/ui/dialog.css', './admin.css'],
})
export class ZonesPage {
  private readonly api = inject(PricingApi);
  private readonly toast = inject(ToastService);
  private readonly injector = inject(Injector);
  private readonly confirm = viewChild.required(ConfirmDialog);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('formDialog');
  private returnFocusTo: HTMLElement | null = null;

  protected readonly zones = signal<Zone[]>([]);
  /** Rate cards per zone (as origin or destination); null when the cards could not be counted. */
  protected readonly cardCounts = signal<Map<string, number> | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<AppError | null>(null);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<AppError | null>(null);
  protected readonly editing = signal<Zone | null>(null);

  protected readonly countLabel = computed(() => {
    const zones = this.zones();
    const active = zones.filter((zone) => zone.active !== false).length;
    return zones.length === 0
      ? ''
      : `${plural(zones.length, 'zone')}, ${active.toLocaleString('en-US')} active`;
  });

  protected readonly form = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.maxLength(30),
        Validators.pattern(ZONE_CODE_PATTERN),
      ],
    }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, notBlank, Validators.maxLength(100)],
    }),
    description: new FormControl('', { nonNullable: true, validators: Validators.maxLength(500) }),
  });

  protected readonly codeMessages = {
    required: 'Enter a zone code, for example COLOMBO.',
    pattern: 'Use capital letters, for example COLOMBO. Start with a letter; digits, - and _ are allowed.',
    maxlength: 'Keep the zone code to 30 characters or fewer.',
  };
  protected readonly nameMessages = {
    required: 'Enter the zone name people will see, for example Colombo.',
    notBlank: 'Enter the zone name people will see, for example Colombo.',
    maxlength: 'Keep the name to 100 characters or fewer.',
  };
  protected readonly descriptionMessages = {
    maxlength: 'Keep the description to 500 characters or fewer.',
  };

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    forkJoin({
      zones: this.api.all<Zone>('zones'),
      // The count is extra information: the zone list still shows when the cards cannot be loaded.
      cards: this.api.all<RateCard>('rate-cards').pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ zones, cards }) => {
        this.zones.set(zones);
        this.cardCounts.set(cards ? countCards(cards) : null);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.loadError.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }

  protected cardCount(zone: Zone): string {
    const counts = this.cardCounts();
    if (!counts) {
      return 'Not available';
    }
    const count = counts.get(zone.id) ?? 0;
    return count === 0 ? 'None yet' : plural(count, 'rate card');
  }

  protected openNew(trigger: HTMLElement | null = null): void {
    this.editing.set(null);
    this.form.reset();
    this.showDialog(trigger);
  }

  protected edit(zone: Zone, trigger: HTMLElement | null = null): void {
    this.editing.set(zone);
    this.form.reset({ code: zone.code, name: zone.name, description: zone.description ?? '' });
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
      .saveZone(
        { code: value.code, name: value.name.trim(), description: value.description.trim() },
        this.editing()?.id,
      )
      .subscribe({
        next: (zone) => {
          this.saving.set(false);
          this.toast.success(`Zone ${zone.name} saved.`);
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

  protected async deactivate(zone: Zone): Promise<void> {
    const counts = this.cardCounts();
    const cards = counts?.get(zone.id) ?? 0;
    const cardNote =
      cards > 0
        ? ` Its ${plural(cards, 'rate card')} stay on record but cannot be used for new prices.`
        : '';
    const confirmed = await this.confirm().ask({
      title: `Deactivate ${zone.name}?`,
      message:
        `${zone.name} stays in past bookings and reports, but customers can no longer get a price or book a ` +
        `delivery to or from it, and it cannot be picked for new rate cards.${cardNote}`,
      confirmLabel: 'Deactivate zone',
      cancelLabel: 'Keep zone',
      danger: true,
    });
    if (!confirmed) {
      return;
    }
    this.api.deactivate('zones', zone.id).subscribe({
      next: () => {
        this.toast.success(`Zone ${zone.name} deactivated.`);
        this.load();
      },
      error: (error: unknown) =>
        this.toast.error(`We could not deactivate ${zone.name}. ${toAppError(error).message}`),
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

function countCards(cards: RateCard[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of cards) {
    const zones = new Set([card.originZoneId, card.destinationZoneId]);
    for (const id of zones) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}
