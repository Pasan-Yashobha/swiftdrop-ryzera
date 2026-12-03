import { CommonModule } from '@angular/common';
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
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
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
import { generateId } from '../../shared/util/id';

/**
 * State of the live stream shown in the header. Only `live` means events really arrive; every other
 * state means the board is kept up to date by the 15 second polling alone.
 */
export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

const STREAM_LABELS: Readonly<Record<StreamStatus, string>> = {
  connecting: 'Connecting',
  live: 'Live Sync',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
};

/** Pause before the next attempt to open the stream after it failed or dropped; the last value repeats. */
const RECONNECT_DELAYS_MS: readonly number[] = [2_000, 5_000, 10_000, 30_000];
/** From this many failed attempts in a row the header says Offline instead of Reconnecting. */
const OFFLINE_AFTER_FAILURES = 3;

type LoadSource = 'parcels' | 'couriers' | 'history';

@Component({
  selector: 'app-dispatch-console',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dispatch-console.page.html',
  styleUrl: './dispatch-console.page.css',
})
export class DispatchConsolePage implements OnInit {
  private readonly api = inject(DispatchApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly user = this.auth.user;
  readonly role = this.auth.role;

  // Real-time state
  readonly unassignedParcels = signal<UnassignedParcel[]>([]);
  readonly courierWorkloads = signal<CourierWorkload[]>([]);
  readonly assignmentHistory = signal<Assignment[]>([]);

  // Selection & UI state
  readonly selectedParcel = signal<UnassignedParcel | null>(null);
  readonly selectedCourier = signal<CourierWorkload | null>(null);
  readonly expandedParcelId = signal<string | null>(null);
  readonly activeTab = signal<'board' | 'couriers' | 'reports'>('board');

  // Filters
  readonly zoneFilter = signal<string>('');
  readonly sizeFilter = signal<string>('');

  // Modals & Feedback
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  /** Why a list could not be loaded (the API's message). Each entry clears itself when that list loads again. */
  private readonly loadFailures = signal<Partial<Record<LoadSource, string>>>({});
  readonly loadError = computed(() => Object.values(this.loadFailures())[0] ?? null);

  readonly streamStatus = signal<StreamStatus>('connecting');
  readonly streamLabel = computed(() => STREAM_LABELS[this.streamStatus()]);

  readonly isAssignConfirmOpen = signal<boolean>(false);
  readonly isAutoAssignOpen = signal<boolean>(false);
  readonly selectedAutoStrategy = signal<'LEAST_LOADED' | 'ZONE_BASED'>('LEAST_LOADED');
  readonly autoAssignResult = signal<AutoAssignResponse | null>(null);

  readonly isReassignOpen = signal<boolean>(false);
  readonly reassignTargetAssignment = signal<Assignment | null>(null);
  readonly reassignNewCourierId = signal<string>('');
  readonly reassignReason = signal<string>('');

  private eventSource: EventSource | null = null;
  private ticketRequest: Subscription | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private failedStreamAttempts = 0;
  private pollIntervalId: ReturnType<typeof setInterval> | null = null;

  getOnTheRoadCount(): number {
    return this.courierWorkloads().reduce((sum, c) => sum + c.activeDeliveries, 0);
  }

  getFailedCount(): number {
    return this.assignmentHistory().filter((a) => a.status === 'REASSIGNED' || a.status === 'CANCELLED').length;
  }

  // Signature Load Meter: 8 Lane Squares
  getSlots(active: number, max: number): { filled: boolean; index: number }[] {
    const total = max || 8;
    return Array.from({ length: total }, (_, i) => ({
      filled: i < active,
      index: i + 1,
    }));
  }

  getSuggestedCourier(parcel: UnassignedParcel): CourierWorkload | null {
    const couriers = this.courierWorkloads().filter((c) => c.available && c.activeDeliveries < c.maxActive);
    if (couriers.length === 0) return null;
    if (parcel.pickupArea) {
      const match = couriers.find((c) => c.zoneId && parcel.pickupArea?.toLowerCase().includes(c.zoneId.toLowerCase()));
      if (match) return match;
    }
    return couriers.slice().sort((a, b) => a.activeDeliveries - b.activeDeliveries)[0] || null;
  }

  selectWithSuggestion(parcel: UnassignedParcel, suggestion: CourierWorkload | null): void {
    this.selectedParcel.set(parcel);
    if (suggestion) {
      this.selectedCourier.set(suggestion);
      this.isAssignConfirmOpen.set(true);
    }
  }

  getCourierName(courierId: string): string {
    return `Courier #${courierId.substring(0, 6)}`;
  }

  getCourierZone(zoneId?: string): string {
    return zoneId ? `${zoneId.substring(0, 8)} zone` : 'Island wide';
  }

  getTimeWaiting(createdAt: string): string {
    if (!createdAt) return '-';
    const mins = Math.max(1, Math.round((Date.now() - new Date(createdAt).getTime()) / (60 * 1000)));
    return `${mins} min`;
  }

  ngOnInit(): void {
    this.refreshAll();
    this.connectLiveStream();

    // 15s background polling fallback as per specification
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

  refreshAll(): void {
    this.refreshParcels();
    this.refreshCouriers();
    this.refreshHistory();
  }

  refreshParcels(): void {
    this.api
      .getUnassignedParcels(this.zoneFilter(), this.sizeFilter())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (parcels) => {
          this.setLoadFailure('parcels', null);
          this.unassignedParcels.set(parcels);
          // Clear selected parcel if no longer in unassigned list
          const sel = this.selectedParcel();
          if (sel && !parcels.some((p) => p.parcelId === sel.parcelId)) {
            this.selectedParcel.set(null);
          }
        },
        error: (err: unknown) =>
          this.setLoadFailure('parcels', `Could not load the waiting parcels: ${toAppError(err).message}`),
      });
  }

  refreshCouriers(): void {
    this.api
      .getCourierWorkloads()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (couriers) => {
          this.setLoadFailure('couriers', null);
          this.courierWorkloads.set(couriers);
        },
        error: (err: unknown) =>
          this.setLoadFailure('couriers', `Could not load the couriers: ${toAppError(err).message}`),
      });
  }

  refreshHistory(): void {
    this.api
      .getAssignments()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (history) => {
          this.setLoadFailure('history', null);
          this.assignmentHistory.set(history);
        },
        error: (err: unknown) =>
          this.setLoadFailure('history', `Could not load the assignment log: ${toAppError(err).message}`),
      });
  }

  toggleParcelSelect(parcel: UnassignedParcel): void {
    if (this.selectedParcel()?.parcelId === parcel.parcelId) {
      this.selectedParcel.set(null);
    } else {
      this.selectedParcel.set(parcel);
      this.clearAlerts();
    }
  }

  toggleParcelExpand(parcelId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.expandedParcelId.update((id) => (id === parcelId ? null : parcelId));
  }

  onCourierCardClick(courier: CourierWorkload): void {
    if (!courier.available) {
      this.errorMessage.set(`Courier is currently offline.`);
      return;
    }
    if (courier.activeDeliveries >= courier.maxActive) {
      this.errorMessage.set(`Courier is at maximum capacity (${courier.maxActive}/${courier.maxActive}).`);
      return;
    }

    const parcel = this.selectedParcel();
    if (!parcel) {
      this.selectedCourier.set(courier);
      this.errorMessage.set(`Please select a parcel on the left before choosing a courier.`);
      return;
    }

    this.selectedCourier.set(courier);
    this.isAssignConfirmOpen.set(true);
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

    this.api
      .assignManual(parcel.parcelId, courier.courierId, idempotencyKey)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isLoading.set(false);
          this.isAssignConfirmOpen.set(false);
          this.successMessage.set(`Parcel ${parcel.trackingNumber} successfully assigned to courier!`);
          this.selectedParcel.set(null);
          this.selectedCourier.set(null);
          this.refreshAll();
        },
        error: (err: unknown) => {
          // The parcel stays in the queue and selected, so the dispatcher can pick another courier.
          this.isLoading.set(false);
          this.isAssignConfirmOpen.set(false);
          this.selectedCourier.set(null);
          this.errorMessage.set(`Parcel ${parcel.trackingNumber} was not assigned: ${toAppError(err).message}`);
          this.refreshAll();
        },
      });
  }

  openAutoAssignDialog(): void {
    this.clearAlerts();
    this.autoAssignResult.set(null);
    this.isAutoAssignOpen.set(true);
  }

  confirmAutoAssign(): void {
    const parcels = this.unassignedParcels();
    if (parcels.length === 0) {
      this.errorMessage.set('No unassigned parcels available to auto-assign.');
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
          this.successMessage.set(
            `Auto-assignment finished: ${result.assigned.length} assigned, ${result.skipped.length} skipped.`
          );
          this.refreshAll();
        },
        error: (err: unknown) => {
          this.isLoading.set(false);
          this.errorMessage.set(`Auto-assignment failed: ${toAppError(err).message}`);
          this.refreshAll();
        },
      });
  }

  openReassignModal(assignment: Assignment): void {
    this.clearAlerts();
    this.reassignTargetAssignment.set(assignment);
    this.reassignNewCourierId.set('');
    this.reassignReason.set('');
    this.isReassignOpen.set(true);
  }

  confirmReassign(): void {
    const assignment = this.reassignTargetAssignment();
    const newCourier = this.reassignNewCourierId();
    const reason = this.reassignReason().trim();

    if (!assignment || !newCourier) {
      this.errorMessage.set('Please select a target courier for reassignment.');
      return;
    }
    if (!reason) {
      this.errorMessage.set('Reassignment reason is mandatory for audit compliance.');
      return;
    }

    this.isLoading.set(true);
    this.clearAlerts();
    this.api
      .reassign(assignment.parcelId, newCourier, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isLoading.set(false);
          this.isReassignOpen.set(false);
          this.successMessage.set(`Parcel successfully reassigned to new courier!`);
          this.refreshAll();
        },
        error: (err: unknown) => {
          this.isLoading.set(false);
          this.errorMessage.set(`Reassignment failed: ${toAppError(err).message}`);
          this.refreshAll();
        },
      });
  }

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
    } catch (e) {
      console.warn('SSE stream not available, falling back to polling', e);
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
        // Whatever happened while the stream was down was missed: read the board again.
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

  getLoadColorClass(active: number, max: number): string {
    const ratio = active / max;
    if (ratio >= 1.0) {
      return 'workload-bar--full'; // Red
    }
    if (ratio >= 0.75) {
      return 'workload-bar--warning'; // Amber
    }
    return 'workload-bar--ok'; // Green
  }

  getLoadPercentage(active: number, max: number): number {
    return Math.min(100, Math.round((active / (max || 8)) * 100));
  }

  clearAlerts(): void {
    this.errorMessage.set(null);
    this.successMessage.set(null);
  }

  closeModal(): void {
    this.isAssignConfirmOpen.set(false);
    this.isAutoAssignOpen.set(false);
    this.isReassignOpen.set(false);
  }
}
