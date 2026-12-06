import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, interval, Observable, Subscription } from 'rxjs';
import { PricingApi } from '../../core/api/pricing.api';
import { ReportsApiService } from '../../core/api/reports-api.service';
import { UserAdminApi } from '../../core/api/user-admin.api';
import { AuthService } from '../../core/auth/auth.service';
import { AppError, toAppError } from '../../core/http/app-error';
import { Zone } from '../../core/models/pricing.model';
import {
  CourierPerformance,
  DailyDeliveryPoint,
  ReportPreset,
  ReportSummary,
  ZoneDeliveryStats,
} from '../../core/models/reports.model';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Icon } from '../../shared/ui/icon/icon';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { downloadBlob } from '../../shared/util/download-file';
import { formatDateTime } from '../../shared/util/format';
import { MeasureWidth } from './measure-width.directive';
import {
  daysInRange,
  fillDays,
  formatMinutes,
  formatRate,
  isPlaceholderName,
  lineChart,
  longDay,
  shortDay,
  stackedChart,
} from './report-charts';

/** The model's presets plus the calendar month so far. */
export type RangePreset = ReportPreset | 'month';

/** Longest range the page asks for. */
export const MAX_RANGE_DAYS = 366;

interface PresetOption {
  id: Exclude<RangePreset, 'custom'>;
  label: string;
}

const PRESETS: readonly PresetOption[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
];

type SortField = keyof Pick<
  CourierPerformance,
  'courierName' | 'assignedCount' | 'reassignedAwayCount' | 'deliveredCount' | 'failedAttempts' | 'averageDeliveryMinutes'
>;

/** One request-backed block of the page with its own loading, error and data. */
class ReportPanel<T> {
  readonly data = signal<T | null>(null);
  readonly loading = signal(false);
  readonly error = signal<AppError | null>(null);
  private request: Subscription | null = null;

  load(source: Observable<T>, silent = false): void {
    this.request?.unsubscribe();
    if (!silent) {
      this.loading.set(true);
    }
    this.error.set(null);
    this.request = source.subscribe({
      next: (data) => {
        this.data.set(data);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }

  cancel(): void {
    this.request?.unsubscribe();
    this.request = null;
    this.loading.set(false);
  }
}

/**
 * /admin/reports (ADMIN and DISPATCHER): delivery figures for a date range. Each block (summary, daily charts,
 * zones, riders) loads on its own, so one slow or failing figure does not hide the others.
 */
@Component({
  selector: 'app-reports-page',
  imports: [ErrorAlert, EmptyState, Icon, TableSkeleton, MoneyPipe, MeasureWidth],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reports.page.html',
  styleUrls: ['../console-page.css', './reports.page.css'],
})
export class ReportsPage implements OnInit {
  private readonly reportsApi = inject(ReportsApiService);
  private readonly users = inject(UserAdminApi);
  private readonly pricing = inject(PricingApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly presets = PRESETS;
  protected readonly rate = formatRate;
  protected readonly minutes = formatMinutes;
  protected readonly day = longDay;
  protected readonly dayShort = shortDay;

  // Filters
  readonly preset = signal<RangePreset>('7d');
  readonly from = signal<string>('');
  readonly to = signal<string>('');
  readonly selectedZone = signal<string>('');
  readonly autoRefresh = signal<boolean>(true);
  /** Today as a date input value; the latest day that can be picked. */
  readonly today = signal(toDateString(new Date()));
  /** The range behind the figures on screen. */
  readonly loadedRange = signal<{ from: string; to: string }>({ from: '', to: '' });

  // Courier table sorting
  readonly sortField = signal<SortField>('deliveredCount');
  readonly sortDirection = signal<'asc' | 'desc'>('desc');

  // Panels
  protected readonly summaryPanel = new ReportPanel<ReportSummary>();
  protected readonly dailyPanel = new ReportPanel<DailyDeliveryPoint[]>();
  protected readonly courierPanel = new ReportPanel<CourierPerformance[]>();
  protected readonly zonePanel = new ReportPanel<ZoneDeliveryStats[]>();

  readonly exporting = signal<boolean>(false);
  readonly exportError = signal<AppError | null>(null);

  readonly summary = this.summaryPanel.data;
  readonly dailyPoints = computed(() => this.dailyPanel.data() ?? []);
  readonly couriers = computed(() => this.courierPanel.data() ?? []);
  readonly zones = computed(() => this.zonePanel.data() ?? []);
  readonly loading = computed(
    () =>
      this.summaryPanel.loading() ||
      this.dailyPanel.loading() ||
      this.courierPanel.loading() ||
      this.zonePanel.loading(),
  );

  /** Real names for riders and zones, looked up once (administrators only); the report may only carry a placeholder. */
  private readonly courierNames = signal<ReadonlyMap<string, string>>(new Map());
  private readonly zoneNames = signal<ReadonlyMap<string, string>>(new Map());

  // Chart box widths, measured in the browser.
  readonly trendWidth = signal(560);
  readonly outcomeWidth = signal(560);

  /** Charts whose data table is shown on screen (it is always available to screen readers). */
  readonly openTables = signal<ReadonlySet<string>>(new Set());

  readonly rangeError = computed(() => rangeProblem(this.from(), this.to(), this.today()));

  readonly rangeLabel = computed(() => {
    const { from, to } = this.loadedRange();
    if (!from || !to) {
      return '';
    }
    return from === to ? longDay(from) : `${longDay(from)} to ${longDay(to)}`;
  });

  readonly updatedLabel = computed(() => formatDateTime(this.summary()?.lastUpdatedAt));

  readonly isEmpty = computed(() => {
    const s = this.summary();
    return s !== null && s.created === 0 && s.delivered === 0 && s.failed === 0 && s.returned === 0;
  });

  readonly kpis = computed(() => {
    const s = this.summary();
    if (!s) {
      return [];
    }
    return [
      { label: 'Parcels booked', value: count(s.created), note: 'Bookings made in this period' },
      { label: 'Delivered', value: count(s.delivered), note: 'Handed over at the drop-off' },
      { label: 'Failed attempts', value: count(s.failed), note: 'The rider could not complete the drop-off' },
      { label: 'Returned', value: count(s.returned), note: 'Sent back to the sender' },
      {
        label: 'Attempt success',
        value: formatRate(s.attemptRate),
        note: 'Delivered out of all delivery attempts',
      },
      {
        label: 'Final delivery rate',
        value: formatRate(s.finalOutcomeRate),
        note: 'Delivered out of parcels that were delivered or returned',
      },
      { label: 'Active riders', value: count(s.activeCouriers), note: 'Riders with at least one job' },
    ];
  });

  /** Every day of the loaded range, with the quiet days filled in as zeros. */
  readonly days = computed(() => {
    const { from, to } = this.loadedRange();
    return fillDays(this.dailyPoints(), from, to);
  });
  readonly dailyEmpty = computed(() =>
    this.days().every((p) => p.created === 0 && p.delivered === 0 && p.failed === 0),
  );
  readonly dailyTotals = computed(() =>
    this.days().reduce(
      (sum, p) => ({
        created: sum.created + p.created,
        delivered: sum.delivered + p.delivered,
        failed: sum.failed + p.failed,
      }),
      { created: 0, delivered: 0, failed: 0 },
    ),
  );
  readonly lineChart = computed(() => lineChart(this.days(), this.trendWidth()));
  readonly stackedBarChart = computed(() => stackedChart(this.days(), this.outcomeWidth()));

  readonly trendLabel = computed(() => {
    const t = this.dailyTotals();
    return (
      `Line chart of parcels booked and delivered each day, ${this.rangeLabel()}. ` +
      `${t.created} booked and ${t.delivered} delivered in total. The table that follows lists every day.`
    );
  });
  readonly outcomeLabel = computed(() => {
    const t = this.dailyTotals();
    return (
      `Stacked bar chart of delivered parcels and failed attempts each day, ${this.rangeLabel()}. ` +
      `${t.delivered} delivered and ${t.failed} failed attempts in total. The table that follows lists every day.`
    );
  });

  /** Zones with their real names, busiest first. */
  readonly zoneRows = computed(() => {
    const names = this.zoneNames();
    let unnamed = 0;
    return this.zones()
      .map((z) => {
        const known = names.get(z.zoneId);
        const name =
          known ?? (isPlaceholderName(z.zoneName, 'Zone') ? `Unnamed zone ${++unnamed}` : z.zoneName);
        return { ...z, name };
      })
      .sort((a, b) => b.createdCount - a.createdCount || a.name.localeCompare(b.name));
  });
  readonly zoneMax = computed(() =>
    Math.max(1, ...this.zoneRows().map((z) => Math.max(z.createdCount, z.deliveredCount))),
  );
  readonly feeTotal = computed(() => this.zones().reduce((sum, z) => sum + (z.feeTotal ?? 0), 0));
  readonly zoneLabel = computed(() => {
    const rows = this.zoneRows();
    return (
      `Bar chart of parcels booked and delivered in each of ${rows.length} zones, ${this.rangeLabel()}. ` +
      'The table that follows lists every zone with failed attempts and fees.'
    );
  });
  /** Zones offered in the filter, by name. */
  readonly zoneOptions = computed(() => [...this.zoneRows()].sort((a, b) => a.name.localeCompare(b.name)));
  readonly selectedZoneName = computed(
    () => this.zoneRows().find((z) => z.zoneId === this.selectedZone())?.name ?? '',
  );

  readonly sortedCouriers = computed(() => {
    const names = this.courierNames();
    let unnamed = 0;
    const list = this.couriers().map((c) => {
      const known = names.get(c.courierId);
      const courierName =
        known ?? (isPlaceholderName(c.courierName, 'Courier') ? `Unnamed rider ${++unnamed}` : c.courierName);
      return { ...c, courierName };
    });
    const field = this.sortField();
    const dir = this.sortDirection() === 'asc' ? 1 : -1;

    return list.sort((a, b) => {
      const valA = a[field];
      const valB = b[field];

      if (valA == null && valB == null) return 0;
      if (valA == null) return 1;
      if (valB == null) return -1;

      if (typeof valA === 'string' && typeof valB === 'string') {
        return valA.localeCompare(valB) * dir;
      }
      return ((valA as number) - (valB as number)) * dir;
    });
  });

  readonly courierColumns: readonly { field: SortField; label: string; numeric: boolean }[] = [
    { field: 'courierName', label: 'Rider', numeric: false },
    { field: 'assignedCount', label: 'Assigned', numeric: true },
    { field: 'reassignedAwayCount', label: 'Passed on', numeric: true },
    { field: 'deliveredCount', label: 'Delivered', numeric: true },
    { field: 'failedAttempts', label: 'Failed attempts', numeric: true },
    { field: 'averageDeliveryMinutes', label: 'Average delivery time', numeric: true },
  ];

  ngOnInit(): void {
    this.lookUpNames();
    this.applyPreset('7d');
    this.setupAutoRefresh();
  }

  applyPreset(preset: RangePreset): void {
    this.preset.set(preset);
    const now = new Date();
    const todayStr = toDateString(now);
    this.today.set(todayStr);

    if (preset === 'today') {
      this.from.set(todayStr);
      this.to.set(todayStr);
    } else if (preset === '7d') {
      this.from.set(toDateString(daysBefore(now, 6)));
      this.to.set(todayStr);
    } else if (preset === '30d') {
      this.from.set(toDateString(daysBefore(now, 29)));
      this.to.set(todayStr);
    } else if (preset === 'month') {
      this.from.set(toDateString(new Date(now.getFullYear(), now.getMonth(), 1)));
      this.to.set(todayStr);
    }

    this.loadData();
  }

  protected setFrom(value: string): void {
    this.from.set(value);
    this.onCustomDateChange();
  }

  protected setTo(value: string): void {
    this.to.set(value);
    this.onCustomDateChange();
  }

  /** A picked date loads the report once both ends are set and the range makes sense. */
  onCustomDateChange(): void {
    this.preset.set('custom');
    if (this.from() && this.to() && !this.rangeError()) {
      this.loadData();
    }
  }

  onZoneChange(zoneId: string): void {
    this.selectedZone.set(zoneId);
    this.loadDaily();
  }

  toggleAutoRefresh(): void {
    this.autoRefresh.update((v) => !v);
  }

  toggleTable(id: string): void {
    this.openTables.update((open) => {
      const next = new Set(open);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  setSorting(field: SortField): void {
    if (this.sortField() === field) {
      this.sortDirection.update((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortField.set(field);
      this.sortDirection.set(field === 'courierName' ? 'asc' : 'desc');
    }
  }

  protected ariaSort(field: SortField): 'ascending' | 'descending' | null {
    if (this.sortField() !== field) {
      return null;
    }
    return this.sortDirection() === 'asc' ? 'ascending' : 'descending';
  }

  /**
   * Loads every block for the current filters. Requests still in flight are cancelled and replaced, so the figures
   * always belong to the latest filters. A silent load (auto refresh) keeps the current figures on screen.
   */
  loadData(silent = false): void {
    this.loadedRange.set({ from: this.from(), to: this.to() });
    this.loadSummary(silent);
    this.loadDaily(silent);
    this.loadCouriers(silent);
    this.loadZones(silent);
  }

  loadSummary(silent = false): void {
    const { from, to } = this.range();
    this.summaryPanel.load(this.reportsApi.getSummary(from, to), silent);
  }

  loadDaily(silent = false): void {
    const { from, to } = this.range();
    this.dailyPanel.load(
      this.reportsApi.getDeliveriesPerDay(from, to, this.selectedZone() || undefined),
      silent,
    );
  }

  loadCouriers(silent = false): void {
    const { from, to } = this.range();
    this.courierPanel.load(this.reportsApi.getCourierPerformance(from, to), silent);
  }

  loadZones(silent = false): void {
    const { from, to } = this.range();
    this.zonePanel.load(this.reportsApi.getZones(from, to), silent);
  }

  exportCsv(): void {
    this.exporting.set(true);
    this.exportError.set(null);
    const { from, to } = this.range();
    const zoneVal = this.selectedZone() || undefined;

    this.reportsApi
      .exportCsv(from, to, zoneVal)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.exporting.set(false)),
      )
      .subscribe({
        next: (blob) => {
          downloadBlob(blob, `reports-${from ?? 'all'}_${to ?? 'all'}.csv`);
        },
        error: (err: unknown) => {
          this.exportError.set(toAppError(err));
        },
      });
  }

  protected barWidth(value: number): string {
    return `${(value / this.zoneMax()) * 100}%`;
  }

  private range(): { from: string | undefined; to: string | undefined } {
    const { from, to } = this.loadedRange();
    return { from: from || undefined, to: to || undefined };
  }

  /** Names are a nicety: without them riders and zones read "Unnamed rider 1" and the figures still load. */
  private lookUpNames(): void {
    if (!this.auth.isAdmin()) {
      return;
    }
    this.users
      .list({ role: 'COURIER', page: 0, size: 200 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => this.courierNames.set(new Map(page.content.map((u) => [u.id, u.fullName]))),
        error: () => this.courierNames.set(new Map()),
      });
    this.pricing
      .all<Zone>('zones')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (zones) => this.zoneNames.set(new Map(zones.map((z) => [z.id, z.name]))),
        error: () => this.zoneNames.set(new Map()),
      });
  }

  private setupAutoRefresh(): void {
    this.destroyRef.onDestroy(() => {
      this.summaryPanel.cancel();
      this.dailyPanel.cancel();
      this.courierPanel.cancel();
      this.zonePanel.cancel();
    });
    interval(60000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.autoRefresh() && !this.loading()) {
          this.loadData(true);
        }
      });
  }
}

function count(value: number): string {
  return (value ?? 0).toLocaleString('en-US');
}

function daysBefore(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days);
}

function toDateString(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** What is wrong with a picked range, as a sentence that says how to fix it; null when it is fine. */
export function rangeProblem(from: string, to: string, today: string): string | null {
  if (!from || !to) {
    return 'Pick both a start date and an end date.';
  }
  if (to > today) {
    return `Pick an end date on or before today, ${longDay(today)}.`;
  }
  if (from > to) {
    return `The start date is after the end date. Pick a start date on or before ${longDay(to)}.`;
  }
  if (daysInRange(from, to) > MAX_RANGE_DAYS) {
    return 'Pick a range of one year or less.';
  }
  return null;
}
