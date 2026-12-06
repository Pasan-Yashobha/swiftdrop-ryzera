import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { DispatchApi } from '../../core/api/dispatch.api';
import { AuthService } from '../../core/auth/auth.service';
import { toAppError } from '../../core/http/app-error';
import {
  Assignment,
  AutoAssignResponse,
  CourierWorkload,
  UnassignedParcel,
} from '../../core/models/dispatch.model';
import { WhenPipe } from '../../shared/pipes/when.pipe';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { Icon } from '../../shared/ui/icon/icon';
import { Skeleton } from '../../shared/ui/spinner/skeleton';
import { formatWeight, formatWhen, humanize } from '../../shared/util/present';
import { generateId } from '../../shared/util/id';
import { DispatchDirectory, ParcelFacts } from './dispatch-directory';

/**
 * State of the live updates shown in the page head. Only `live` means events really arrive; every other
 * state means the board is kept up to date by the 15 second polling alone.
 */
export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

const STREAM_LABELS: Readonly<Record<StreamStatus, string>> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
};

/** Pause before the next attempt to open the stream after it failed or dropped; the last value repeats. */
const RECONNECT_DELAYS_MS: readonly number[] = [2_000, 5_000, 10_000, 30_000];
/** From this many failed attempts in a row the page says Offline instead of Reconnecting. */
const OFFLINE_AFTER_FAILURES = 3;
/** How many log rows show before "Show all". */
const LOG_PREVIEW = 12;

type LoadSource = 'parcels' | 'couriers' | 'history';
export type AutoStrategy = 'LEAST_LOADED' | 'ZONE_BASED';

const SIZE_LABELS: Readonly<Record<string, string>> = { SMALL: 'Small', MEDIUM: 'Medium', LARGE: 'Large' };

const STRATEGY_LABELS: Readonly<Record<string, string>> = {
  MANUAL: 'By hand',
  LEAST_LOADED: 'Automatic, spread evenly',
  ZONE_BASED: 'Automatic, by zone',
};

const ASSIGNMENT_STATUS: Readonly<Record<Assignment['status'], { label: string; badge: string }>> = {
  ACTIVE: { label: 'With courier', badge: 'badge--assigned' },
  REASSIGNED: { label: 'Moved', badge: 'badge--neutral' },
  COMPLETED: { label: 'Finished', badge: 'badge--delivered' },
  CANCELLED: { label: 'Cancelled', badge: 'badge--cancelled' },
};

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

@Component({
  selector: 'app-dispatch-console',
  standalone: true,
  imports: [FormsModule, WhenPipe, Icon, Skeleton, EmptyState],
  providers: [DispatchDirectory],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dispatch-console.page.html',
  styleUrls: ['../../shared/ui/dialog.css', './dispatch-console.page.css'],
})
export class DispatchConsolePage implements OnInit {
  private readonly api = inject(DispatchApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly directory = inject(DispatchDirectory);

  readonly user = this.auth.user;
  readonly role = this.auth.role;

  // Board data
  readonly unassignedParcels = signal<UnassignedParcel[]>([]);
  readonly courierWorkloads = signal<CourierWorkload[]>([]);
  readonly assignmentHistory = signal<Assignment[]>([]);
  readonly loaded = signal<Readonly<Record<LoadSource, boolean>>>({
    parcels: false,
    couriers: false,
    history: false,
  });

  // Selection
  readonly selectedParcel = signal<UnassignedParcel | null>(null);
  readonly selectedCourier = signal<CourierWorkload | null>(null);
  readonly dragOverCourierId = signal<string | null>(null);

  // Filters
  readonly zoneFilter = signal<string>('');
  readonly sizeFilter = signal<string>('');
  /** The filters the shown list was loaded with (so the empty state can say "no match"). */
  readonly appliedFilters = signal<{ zone: string; size: string }>({ zone: '', size: '' });

  // Feedback
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  /** Why a list could not be loaded (the API's message). Each entry clears itself when that list loads again. */
  private readonly loadFailures = signal<Partial<Record<LoadSource, string>>>({});
  readonly loadError = computed(() => Object.values(this.loadFailures())[0] ?? null);
  readonly parcelsError = computed(() => this.loadFailures().parcels ?? null);
  readonly couriersError = computed(() => this.loadFailures().couriers ?? null);
  readonly historyError = computed(() => this.loadFailures().history ?? null);

  readonly streamStatus = signal<StreamStatus>('connecting');
  readonly streamLabel = computed(() => STREAM_LABELS[this.streamStatus()]);

  // Dialogs
  readonly isAssignConfirmOpen = signal<boolean>(false);
  readonly isAutoAssignOpen = signal<boolean>(false);
  readonly selectedAutoStrategy = signal<AutoStrategy>('LEAST_LOADED');
  readonly autoAssignResult = signal<AutoAssignResponse | null>(null);
  /** How many parcels the open auto-assign dialog is about (fixed when it opens). */
  readonly autoAssignCount = signal(0);

  readonly isReassignOpen = signal<boolean>(false);
  readonly reassignTargetAssignment = signal<Assignment | null>(null);
  readonly reassignNewCourierId = signal<string>('');
  readonly reassignReason = signal<string>('');
  readonly reassignTouched = signal(false);
  /** A problem inside an open dialog (the dialog covers the page alert). */
  readonly dialogError = signal<string | null>(null);

  readonly showWholeLog = signal(false);

  private readonly assignDialog = viewChild<ElementRef<HTMLDialogElement>>('assignDialog');
  private readonly autoDialog = viewChild<ElementRef<HTMLDialogElement>>('autoDialog');
  private readonly reassignDialog = viewChild<ElementRef<HTMLDialogElement>>('reassignDialog');

  private eventSource: EventSource | null = null;
  private ticketRequest: Subscription | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private failedStreamAttempts = 0;
  private pollIntervalId: ReturnType<typeof setInterval> | null = null;

  // ---------- Derived views ----------

  readonly onShiftCount = computed(() => this.courierWorkloads().filter((c) => c.available).length);

  readonly summary = computed(() => {
    const waiting = this.unassignedParcels().length;
    const onShift = this.onShiftCount();
    const parcels = this.loaded().parcels
      ? `${waiting} ${waiting === 1 ? 'parcel' : 'parcels'} waiting`
      : this.parcelsError()
        ? 'Waiting parcels not loaded'
        : 'Loading the waiting parcels';
    const couriers = this.loaded().couriers
      ? `${onShift} ${onShift === 1 ? 'courier' : 'couriers'} on shift`
      : this.couriersError()
        ? 'couriers not loaded'
        : 'loading couriers';
    return `${parcels}, ${couriers}.`;
  });

  /** Couriers on duty first, then the ones with the most room. */
  readonly sortedCouriers = computed(() =>
    [...this.courierWorkloads()].sort(
      (a, b) =>
        Number(b.available) - Number(a.available) ||
        a.activeDeliveries / (a.maxActive || 1) - b.activeDeliveries / (b.maxActive || 1),
    ),
  );

  /** "Courier 1", "Courier 2"... for couriers whose name the console cannot read, stable across refreshes. */
  private readonly courierNumbers = computed(() => {
    const ids = [...new Set([...this.courierWorkloads().map((c) => c.courierId), ...this.assignmentHistory().map((a) => a.courierId)])].sort();
    return new Map(ids.map((id, index) => [id, index + 1]));
  });

  readonly visibleLog = computed(() => {
    const rows = [...this.assignmentHistory()].sort((a, b) => b.assignedAt.localeCompare(a.assignedAt));
    return this.showWholeLog() ? rows : rows.slice(0, LOG_PREVIEW);
  });
  readonly hiddenLogCount = computed(() => Math.max(0, this.assignmentHistory().length - LOG_PREVIEW));

  readonly reassignCandidates = computed(() => {
    const current = this.reassignTargetAssignment()?.courierId;
    return this.sortedCouriers().filter((c) => c.courierId !== current && this.canTake(c));
  });

  readonly filtersActive = computed(() => !!this.appliedFilters().zone || !!this.appliedFilters().size);

  constructor() {
    // The native dialogs follow the open flags (focus trap, Escape and the inert page come from <dialog>).
    // They run after rendering, so the dialog content exists when it opens and the first button takes focus.
    afterRenderEffect(() => this.syncDialog(this.assignDialog(), this.isAssignConfirmOpen()));
    afterRenderEffect(() => this.syncDialog(this.autoDialog(), this.isAutoAssignOpen()));
    afterRenderEffect(() => this.syncDialog(this.reassignDialog(), this.isReassignOpen()));
  }

  ngOnInit(): void {
    this.directory.loadZones();
    this.directory.loadCourierNames();
    this.refreshAll();
    this.connectLiveStream();

    // 15 s background polling: the fallback whenever live updates are not connected.
    this.pollIntervalId = setInterval(() => {
      this.refreshParcels();
      this.refreshCouriers();
    }, 15000);

    this.destroyRef.onDestroy(() => {
      this.disconnectLiveStream();
      if (this.pollIntervalId) {
        clearInterval(this.pollIntervalId);
      }
    });
  }

  // ---------- Words for ids ----------

  courierName(courierId: string | null | undefined): string {
    if (!courierId) return 'No courier';
    const name = this.directory.courierNames()[courierId];
    if (name) return name;
    const number = this.courierNumbers().get(courierId);
    return number ? `Courier ${number}` : 'A courier';
  }

  /** Kept for callers of the old console: the courier's name in words. */
  getCourierName(courierId: string): string {
    return this.courierName(courierId);
  }

  zoneName(zoneId: string | null | undefined): string {
    if (!zoneId) return 'All zones';
    return this.directory.zones()[zoneId] ?? 'Own zone';
  }

  facts(parcelId: string): ParcelFacts | null {
    return this.directory.parcels()[parcelId] ?? null;
  }

  trackingOf(parcelId: string): string {
    return this.facts(parcelId)?.trackingNumber ?? 'Tracking number not known';
  }

  routeOf(parcel: Pick<UnassignedParcel, 'parcelId' | 'pickupArea'>): string {
    const facts = this.facts(parcel.parcelId);
    const from = facts?.from ?? parcel.pickupArea ?? null;
    const to = facts?.to ?? null;
    if (from && to) return `${from} to ${to}`;
    if (from) return `From ${from}`;
    if (to) return `To ${to}`;
    return 'Pick-up area not given';
  }

  sizeText(parcel: UnassignedParcel): string {
    const size = SIZE_LABELS[parcel.size] ?? humanize(parcel.size);
    const weight = formatWeight(parcel.weight);
    return [size, weight].filter(Boolean).join(', ');
  }

  getTimeWaiting(createdAt: string): string {
    if (!createdAt) return '';
    const created = new Date(createdAt).getTime();
    if (Number.isNaN(created)) return '';
    const mins = Math.max(1, Math.round((Date.now() - created) / 60_000));
    if (mins < 60) return `Waiting ${mins} min`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `Waiting ${hours} h`;
    return `Waiting since ${formatWhen(createdAt, 'date')}`;
  }

  workloadText(courier: CourierWorkload): string {
    return `${courier.activeDeliveries} of ${courier.maxActive} stops`;
  }

  loadPercent(courier: CourierWorkload): number {
    return Math.min(100, Math.round((courier.activeDeliveries / (courier.maxActive || 1)) * 100));
  }

  isFull(courier: CourierWorkload): boolean {
    return courier.activeDeliveries >= courier.maxActive;
  }

  canTake(courier: CourierWorkload): boolean {
    return courier.available && !this.isFull(courier);
  }

  strategyLabel(strategy: string): string {
    return STRATEGY_LABELS[strategy] ?? humanize(strategy);
  }

  assignmentStatus(status: Assignment['status']): { label: string; badge: string } {
    return ASSIGNMENT_STATUS[status] ?? { label: humanize(status), badge: 'badge--neutral' };
  }

  /** The log note without ids: "Reassigned from <id>: bike broke down" -> "Moved from Courier 2: bike broke down". */
  noteText(reason: string | null | undefined): string {
    if (!reason) return '';
    return reason
      .replace(/^Reassigned from\s+/i, 'Moved from ')
      .replace(UUID, (id) => this.courierName(id.toLowerCase()))
      .trim();
  }

  skippedText(item: { parcelId: string; reason: string }): string {
    const reason = /^[A-Z0-9_]+$/.test(item.reason) ? humanize(item.reason) : this.noteText(item.reason);
    return `${this.trackingOf(item.parcelId)}: ${reason || 'no courier could take it'}`;
  }

  // ---------- Suggestions ----------

  getSuggestedCourier(parcel: UnassignedParcel): CourierWorkload | null {
    const couriers = this.courierWorkloads().filter((c) => this.canTake(c));
    if (couriers.length === 0) return null;
    if (parcel.pickupZone) {
      const match = couriers
        .filter((c) => c.zoneId === parcel.pickupZone)
        .sort((a, b) => a.activeDeliveries - b.activeDeliveries)[0];
      if (match) return match;
    }
    return couriers.slice().sort((a, b) => a.activeDeliveries - b.activeDeliveries)[0] || null;
  }

  selectWithSuggestion(parcel: UnassignedParcel, suggestion: CourierWorkload | null): void {
    this.selectedParcel.set(parcel);
    if (suggestion) {
      this.selectedCourier.set(suggestion);
      this.clearAlerts();
      this.isAssignConfirmOpen.set(true);
    }
  }

  // ---------- Loading ----------

  refreshAll(): void {
    this.refreshParcels();
    this.refreshCouriers();
    this.refreshHistory();
  }

  applyFilters(event?: Event): void {
    event?.preventDefault();
    this.refreshParcels();
  }

  clearFilters(): void {
    this.zoneFilter.set('');
    this.sizeFilter.set('');
    this.refreshParcels();
  }

  refreshParcels(): void {
    const zone = this.zoneFilter();
    const size = this.sizeFilter();
    this.api
      .getUnassignedParcels(zone, size)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (parcels) => {
          this.setLoadFailure('parcels', null);
          this.markLoaded('parcels');
          this.appliedFilters.set({ zone: zone.trim(), size });
          this.unassignedParcels.set(parcels);
          this.directory.rememberWaiting(parcels);
          // Drop the selection once the parcel has left the queue.
          const sel = this.selectedParcel();
          if (sel && !parcels.some((p) => p.parcelId === sel.parcelId)) {
            this.selectedParcel.set(null);
          }
        },
        error: (err: unknown) =>
          this.setLoadFailure('parcels', `Could not load the waiting parcels. ${toAppError(err).message}`),
      });
  }

  refreshCouriers(): void {
    this.api
      .getCourierWorkloads()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (couriers) => {
          this.setLoadFailure('couriers', null);
          this.markLoaded('couriers');
          this.courierWorkloads.set(couriers);
        },
        error: (err: unknown) =>
          this.setLoadFailure('couriers', `Could not load the couriers. ${toAppError(err).message}`),
      });
  }

  refreshHistory(): void {
    this.api
      .getAssignments()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (history) => {
          this.setLoadFailure('history', null);
          this.markLoaded('history');
          this.assignmentHistory.set(history);
          this.directory.lookUp(history.map((row) => row.parcelId));
        },
        error: (err: unknown) =>
          this.setLoadFailure('history', `Could not load the recent assignments. ${toAppError(err).message}`),
      });
  }

  // ---------- Manual assignment ----------

  toggleParcelSelect(parcel: UnassignedParcel): void {
    if (this.selectedParcel()?.parcelId === parcel.parcelId) {
      this.selectedParcel.set(null);
    } else {
      this.selectedParcel.set(parcel);
      this.clearAlerts();
    }
  }

  onCourierCardClick(courier: CourierWorkload): void {
    const name = this.courierName(courier.courierId);
    if (!courier.available) {
      this.errorMessage.set(`${name} is off duty. Choose a courier who is on shift.`);
      return;
    }
    if (this.isFull(courier)) {
      this.errorMessage.set(`${name} already has ${this.workloadText(courier)}. Choose a courier with room.`);
      return;
    }

    const parcel = this.selectedParcel();
    if (!parcel) {
      this.selectedCourier.set(courier);
      this.errorMessage.set('Choose a parcel from the waiting list first, then the courier.');
      return;
    }

    this.selectedCourier.set(courier);
    this.clearAlerts();
    this.isAssignConfirmOpen.set(true);
  }

  // Drag and drop is a shortcut only: every step also has a button.
  onParcelDragStart(event: DragEvent, parcel: UnassignedParcel): void {
    this.selectedParcel.set(parcel);
    event.dataTransfer?.setData('text/plain', parcel.trackingNumber);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  onCourierDragOver(event: DragEvent, courier: CourierWorkload): void {
    if (!this.selectedParcel() || !this.canTake(courier)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dragOverCourierId.set(courier.courierId);
  }

  onCourierDragLeave(courier: CourierWorkload): void {
    if (this.dragOverCourierId() === courier.courierId) {
      this.dragOverCourierId.set(null);
    }
  }

  onCourierDrop(event: DragEvent, courier: CourierWorkload): void {
    event.preventDefault();
    this.dragOverCourierId.set(null);
    this.onCourierCardClick(courier);
  }

  confirmManualAssign(): void {
    const parcel = this.selectedParcel();
    const courier = this.selectedCourier();
    if (!parcel || !courier) {
      return;
    }

    this.isLoading.set(true);
    this.clearAlerts();
    const idempotencyKey = generateId();
    const name = this.courierName(courier.courierId);

    this.api
      .assignManual(parcel.parcelId, courier.courierId, idempotencyKey)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isLoading.set(false);
          this.isAssignConfirmOpen.set(false);
          this.successMessage.set(`${parcel.trackingNumber} is now with ${name}.`);
          this.selectedParcel.set(null);
          this.selectedCourier.set(null);
          this.refreshAll();
        },
        error: (err: unknown) => {
          // The parcel stays in the queue and selected, so the dispatcher can pick another courier.
          this.isLoading.set(false);
          this.isAssignConfirmOpen.set(false);
          this.selectedCourier.set(null);
          this.errorMessage.set(`${parcel.trackingNumber} was not assigned. ${toAppError(err).message}`);
          this.refreshAll();
        },
      });
  }

  // ---------- Automatic assignment ----------

  openAutoAssignDialog(): void {
    this.clearAlerts();
    this.autoAssignResult.set(null);
    this.autoAssignCount.set(this.unassignedParcels().length);
    this.isAutoAssignOpen.set(true);
  }

  confirmAutoAssign(): void {
    const parcels = this.unassignedParcels();
    if (parcels.length === 0) {
      this.errorMessage.set('Nothing is waiting for a courier, so there is nothing to assign.');
      this.isAutoAssignOpen.set(false);
      return;
    }

    this.isLoading.set(true);
    this.clearAlerts();
    const parcelIds = parcels.map((p) => p.parcelId);
    const strategy = this.selectedAutoStrategy();
    const idempotencyKey = generateId();

    this.api
      .autoAssign(parcelIds, strategy, idempotencyKey)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.isLoading.set(false);
          this.autoAssignResult.set(result);
          const assigned = result.assigned.length;
          const skipped = result.skipped.length;
          this.successMessage.set(
            `${assigned} ${assigned === 1 ? 'parcel' : 'parcels'} assigned automatically` +
              (skipped ? `, ${skipped} still waiting.` : '.'),
          );
          this.refreshAll();
        },
        error: (err: unknown) => {
          this.isLoading.set(false);
          const message = `Automatic assignment did not run. ${toAppError(err).message}`;
          this.errorMessage.set(message);
          this.dialogError.set(message);
          this.refreshAll();
        },
      });
  }

  // ---------- Reassignment ----------

  openReassignModal(assignment: Assignment): void {
    this.clearAlerts();
    this.reassignTargetAssignment.set(assignment);
    this.reassignNewCourierId.set('');
    this.reassignReason.set('');
    this.reassignTouched.set(false);
    this.isReassignOpen.set(true);
  }

  confirmReassign(event?: Event): void {
    event?.preventDefault();
    const assignment = this.reassignTargetAssignment();
    const newCourier = this.reassignNewCourierId();
    const reason = this.reassignReason().trim();
    this.reassignTouched.set(true);

    if (!assignment || !newCourier) {
      this.errorMessage.set('Choose the courier who should take the parcel.');
      return;
    }
    if (!reason) {
      this.errorMessage.set('Say why the parcel moves. It is kept in the assignment history.');
      return;
    }

    this.isLoading.set(true);
    this.clearAlerts();
    const name = this.courierName(newCourier);
    this.api
      .reassign(assignment.parcelId, newCourier, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isLoading.set(false);
          this.isReassignOpen.set(false);
          this.successMessage.set(`${this.trackingOf(assignment.parcelId)} moved to ${name}.`);
          this.refreshAll();
        },
        error: (err: unknown) => {
          this.isLoading.set(false);
          const message = `The parcel was not moved. ${toAppError(err).message}`;
          this.errorMessage.set(message);
          this.dialogError.set(message);
          this.refreshAll();
        },
      });
  }

  // ---------- Live updates ----------

  /**
   * EventSource cannot send an Authorization header, so the stream is opened with a one-time ticket that the API
   * hands to a signed-in dispatcher. A ticket works once: after every failure or drop the browser's own reconnect
   * is switched off (the source is closed) and a fresh ticket is requested for the next attempt.
   */
  private connectLiveStream(): void {
    this.ticketRequest?.unsubscribe();
    this.ticketRequest = this.api
      .requestStreamTicket()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ ticket }) => this.openLiveStream(ticket),
        error: () => this.liveStreamLost(),
      });
  }

  private openLiveStream(ticket: string): void {
    let source: EventSource;
    try {
      source = this.api.createStream(ticket);
    } catch {
      this.liveStreamLost();
      return;
    }
    this.eventSource = source;

    source.addEventListener('open', () => {
      if (this.eventSource !== source) {
        return;
      }
      const recovered = this.failedStreamAttempts > 0;
      this.failedStreamAttempts = 0;
      this.streamStatus.set('live');
      if (recovered) {
        // Whatever happened while the connection was down was missed: read the board again.
        this.refreshAll();
      }
    });

    source.addEventListener('assignment.created', () => {
      this.refreshParcels();
      this.refreshCouriers();
      this.refreshHistory();
    });

    source.addEventListener('assignment.reassigned', () => {
      this.refreshCouriers();
      this.refreshHistory();
    });

    source.addEventListener('workload.changed', () => {
      this.refreshCouriers();
    });

    source.addEventListener('error', () => {
      if (this.eventSource === source) {
        this.liveStreamLost();
      }
    });
  }

  private liveStreamLost(): void {
    this.closeLiveStream();
    this.failedStreamAttempts++;
    this.streamStatus.set(this.failedStreamAttempts >= OFFLINE_AFTER_FAILURES ? 'offline' : 'reconnecting');
    const delay = RECONNECT_DELAYS_MS[Math.min(this.failedStreamAttempts, RECONNECT_DELAYS_MS.length) - 1];
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectLiveStream();
    }, delay);
  }

  private closeLiveStream(): void {
    this.eventSource?.close();
    this.eventSource = null;
  }

  private disconnectLiveStream(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ticketRequest?.unsubscribe();
    this.ticketRequest = null;
    this.closeLiveStream();
  }

  // ---------- Helpers ----------

  private setLoadFailure(source: LoadSource, message: string | null): void {
    this.loadFailures.update((failures) => {
      const next = { ...failures };
      if (message === null) {
        delete next[source];
      } else {
        next[source] = message;
      }
      return next;
    });
  }

  private markLoaded(source: LoadSource): void {
    if (!this.loaded()[source]) {
      this.loaded.update((state) => ({ ...state, [source]: true }));
    }
  }

  private syncDialog(ref: ElementRef<HTMLDialogElement> | undefined, open: boolean): void {
    const dialog = ref?.nativeElement;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal?.();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }

  clearAlerts(): void {
    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.dialogError.set(null);
  }

  /** Every way a dialog closes (button, Escape) ends here. */
  closeModal(): void {
    this.isAssignConfirmOpen.set(false);
    this.isAutoAssignOpen.set(false);
    this.isReassignOpen.set(false);
    this.dialogError.set(null);
  }
}
