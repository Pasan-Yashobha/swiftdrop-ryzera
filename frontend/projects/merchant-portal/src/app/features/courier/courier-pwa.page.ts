import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WhenPipe } from '../../shared/pipes/when.pipe';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { Icon } from '../../shared/ui/icon/icon';
import { Skeleton } from '../../shared/ui/spinner/skeleton';
import { formatWhen } from '../../shared/util/present';
import {
  DeliveryStatus,
  FAILURE_REASONS,
  NEXT_STATUSES,
  RouteStop,
  StopRoute,
  actionLabel,
  failureReasonLabel,
  isOpenStop,
  statusBadgeClass,
  statusLabel,
} from './courier.models';
import { CourierService } from './courier.service';

/** While location sharing is on, one position is sent this often. */
const SHARE_EVERY_MS = 60_000;
/** The server accepts at most one report per this many milliseconds. */
const MIN_REPORT_GAP_MS = 10_000;

/**
 * The rider's route board: today's stops, the next one first, one plain action per stop, proof of delivery,
 * failure reasons and today's results. Mobile first; from 64rem the list sits left and the chosen stop right.
 */
@Component({
  selector: 'app-courier-pwa-page',
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet, WhenPipe, Icon, Skeleton, EmptyState],
  providers: [CourierService],
  templateUrl: './courier-pwa.page.html',
  styleUrl: './courier-pwa.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CourierPwaPage implements OnInit, OnDestroy {
  protected readonly courierService = inject(CourierService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stopHeading = viewChild<ElementRef<HTMLElement>>('stopHeading');

  // ---------- Availability ----------
  readonly available = this.courierService.available;
  readonly availabilityLoading = this.courierService.availabilityLoading;
  readonly availabilitySaving = this.courierService.availabilitySaving;
  readonly availabilityBusy = this.courierService.availabilityBusy;
  readonly availabilityError = this.courierService.availabilityError;
  readonly availabilityNotice = this.courierService.availabilityNotice;
  reloadAvailability(): void {
    this.courierService.loadAvailability();
  }
  setAvailability(available: boolean): void {
    this.courierService.setAvailability(available);
  }
  toggleAvailability(): void {
    const current = this.available();
    if (current !== null) {
      this.setAvailability(!current);
    }
  }

  // ---------- Location ----------
  readonly locationBusy = signal(false);
  readonly locationNotice = signal('');
  readonly locationError = signal<string | null>(null);
  /** The switch: while on, the position is reported now and then about once a minute. */
  readonly sharingLocation = signal(false);
  private locationDestroyed = false;
  private nextLocationReportAt = 0;
  private shareTimer: ReturnType<typeof setInterval> | null = null;

  toggleLocationSharing(): void {
    if (this.sharingLocation()) {
      this.stopSharing();
      this.locationError.set(null);
      this.locationNotice.set('');
      return;
    }
    this.sharingLocation.set(true);
    this.reportLocation();
    this.shareTimer = setInterval(() => {
      if (Date.now() >= this.nextLocationReportAt) {
        this.reportLocation();
      }
    }, SHARE_EVERY_MS);
  }

  private stopSharing(): void {
    this.sharingLocation.set(false);
    if (this.shareTimer) {
      clearInterval(this.shareTimer);
      this.shareTimer = null;
    }
  }

  reportLocation(): void {
    if (this.locationBusy()) return;
    this.locationError.set(null);
    this.locationNotice.set('');
    if (Date.now() < this.nextLocationReportAt) {
      this.locationError.set('Wait at least 10 seconds before sending your location again.');
      return;
    }
    if (!navigator.geolocation) {
      this.stopSharing();
      this.locationError.set('This browser cannot share your location.');
      return;
    }
    this.locationBusy.set(true);
    this.locationNotice.set('Finding your location…');
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (this.locationDestroyed) return;
          const { latitude: lat, longitude: lng } = position.coords;
          if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            Math.abs(lat) > 90 ||
            Math.abs(lng) > 180 ||
            !Number.isFinite(position.timestamp) ||
            position.timestamp < 0 ||
            position.timestamp > Date.now()
          ) {
            this.locationBusy.set(false);
            this.locationNotice.set('');
            this.locationError.set('Your phone gave an invalid position. Try again outdoors.');
            return;
          }
          this.locationNotice.set('Sending your location…');
          this.courierService
            .reportLocation(lat, lng, new Date(position.timestamp).toISOString())
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: () => {
                this.nextLocationReportAt = Date.now() + MIN_REPORT_GAP_MS;
                this.locationBusy.set(false);
                this.locationNotice.set(`Location shared at ${formatWhen(new Date(), 'time')}.`);
              },
              error: (error) => {
                this.locationBusy.set(false);
                this.locationNotice.set('');
                const status = error?.status;
                this.locationError.set(
                  status === 401 || status === 403
                    ? 'Sign in again with your courier account to share your location.'
                    : status === 429
                      ? 'Wait at least 10 seconds before sending your location again.'
                      : status === 400
                        ? 'Your location was not accepted. Try again for a fresh position.'
                        : status === 404
                          ? 'Your courier profile is not set up yet. Ask your dispatcher or administrator.'
                          : 'Your location was not sent. Check your connection and try again.',
                );
              },
            });
        },
        (error) => {
          if (this.locationDestroyed) return;
          this.locationBusy.set(false);
          this.locationNotice.set('');
          if (error.code === 1) {
            this.stopSharing();
          }
          this.locationError.set(
            error.code === 1
              ? 'Location access is blocked. Allow it in your browser settings, then turn sharing on again.'
              : error.code === 3
                ? 'Finding your location took too long. Try again outdoors.'
                : 'Your position is not available right now. Try again in a moment.',
          );
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 },
      );
    } catch {
      this.stopSharing();
      this.locationBusy.set(false);
      this.locationNotice.set('');
      this.locationError.set('Your location could not be requested. Check the browser permissions.');
    }
  }

  // ---------- Stops ----------
  readonly failureReasons = FAILURE_REASONS;
  readonly statusLabel = statusLabel;
  readonly statusBadgeClass = statusBadgeClass;
  readonly failureReasonLabel = failureReasonLabel;
  readonly proofPhoto = signal<File | null>(null);
  readonly proofPhotoUrl = signal<string | null>(null);
  readonly photoError = signal<string | null>(null);
  readonly receivedBy = signal('');
  readonly deliveryCode = signal('');
  readonly showFailedSection = signal(false);
  readonly failureReason = signal('');
  readonly formError = signal<string | null>(null);
  readonly selectedStop = this.courierService.selectedStop;
  readonly stops = this.courierService.stops;
  readonly totalStops = this.courierService.totalCount;
  readonly completedStops = this.courierService.completedCount;
  readonly failedStops = this.courierService.failedCount;
  readonly pendingStops = this.courierService.pendingCount;
  readonly loading = this.courierService.loading;
  readonly error = this.courierService.error;
  readonly actionNotice = this.courierService.notice;
  readonly actionError = this.courierService.actionError;
  readonly busy = this.courierService.busy;
  readonly submitting = this.courierService.submitting;
  readonly needsRefresh = this.courierService.needsRefresh;
  readonly blocked = computed(() => this.busy() || this.needsRefresh());
  readonly allowedStatuses = computed(() => {
    const status = this.selectedStop()?.status;
    return status ? (NEXT_STATUSES[status] ?? []) : [];
  });
  readonly progressActions = computed(() =>
    this.allowedStatuses().filter((s) => s !== 'DELIVERED' && s !== 'FAILED'),
  );
  /** The one main step for the chosen stop; the others become secondary buttons. */
  readonly primaryAction = computed<DeliveryStatus | null>(() => {
    const actions = this.progressActions();
    return actions.includes('OUT_FOR_DELIVERY') ? 'OUT_FOR_DELIVERY' : (actions[0] ?? null);
  });
  readonly secondaryActions = computed(() =>
    this.progressActions().filter((s) => s !== this.primaryAction()),
  );

  /** Stops that still need the rider, in route order; the first one is the next stop. */
  readonly openStops = computed(() => this.stops().filter((s) => isOpenStop(s.status)));
  readonly nextStop = computed<RouteStop | null>(() => this.openStops()[0] ?? null);
  readonly laterStops = computed(() => this.openStops().slice(1));
  readonly finishedStops = computed(() => this.stops().filter((s) => !isOpenStop(s.status)));
  readonly doneCount = computed(() => this.totalStops() - this.pendingStops());
  readonly progressText = computed(() => {
    const total = this.totalStops();
    if (this.loading()) {
      return 'Loading your stops…';
    }
    if (this.error()) {
      return 'Your stops could not be loaded.';
    }
    if (total === 0) {
      return 'No stops on your route yet.';
    }
    const done = this.doneCount();
    if (done === total) {
      return `${total} of ${total} ${total === 1 ? 'stop' : 'stops'} done. Nothing left on your route.`;
    }
    return `${done} of ${total} ${total === 1 ? 'stop' : 'stops'} done`;
  });
  readonly progressPercent = computed(() =>
    this.totalStops() === 0 ? 0 : Math.round((this.doneCount() / this.totalStops()) * 100),
  );

  ngOnInit(): void {
    this.reload();
    this.courierService.loadAvailability();
  }
  ngOnDestroy(): void {
    this.locationDestroyed = true;
    this.stopSharing();
    this.removePhoto();
  }
  reload(): void {
    if (this.busy()) return;
    // A refreshed list may select a different assignment; never carry its proof draft over.
    this.clearForm();
    this.actionNotice.set(null);
    this.courierService.loadToday();
  }
  selectStop(stop: RouteStop): void {
    if (this.busy()) return;
    const changed = this.selectedStop()?.assignmentId !== stop.assignmentId;
    this.courierService.selectStop(stop.stopNumber);
    this.clearForm();
    if (changed) {
      // On a phone the chosen stop sits above the list: bring it into view and announce it.
      setTimeout(() => {
        const heading = this.stopHeading()?.nativeElement;
        heading?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
        heading?.focus({ preventScroll: true });
      });
    }
  }
  dismissNotice(): void {
    this.actionNotice.set(null);
  }

  route(stop: RouteStop): StopRoute | null {
    return stop.trackingNo ? (this.courierService.routes()[stop.trackingNo] ?? null) : null;
  }

  routeText(stop: RouteStop): string {
    const route = this.route(stop);
    if (!route || (!route.from && !route.to)) {
      return '';
    }
    if (route.from && route.to) {
      return `${route.from} to ${route.to}`;
    }
    return route.to ? `To ${route.to}` : `From ${route.from}`;
  }

  actionLabel(status: DeliveryStatus): string {
    return actionLabel(status, this.selectedStop()?.status);
  }

  onPhotoSelected(event: Event): void {
    if (this.blocked()) return;
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.removePhoto();
    if (file.size === 0) this.photoError.set('That photo is empty. Take it again.');
    else if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type)) {
      this.photoError.set('Use a JPG, PNG or WebP photo.');
    } else if (file.size > 5 * 1024 * 1024) this.photoError.set('The photo is larger than 5 MB. Take it again at a lower size.');
    else {
      this.proofPhoto.set(file);
      this.proofPhotoUrl.set(URL.createObjectURL(file));
    }
    input.value = '';
  }
  removePhoto(): void {
    const url = this.proofPhotoUrl();
    if (url) URL.revokeObjectURL(url);
    this.proofPhoto.set(null);
    this.proofPhotoUrl.set(null);
    this.photoError.set(null);
  }
  toggleFailedSection(): void {
    this.showFailedSection.update((v) => !v);
    this.formError.set(null);
  }
  markStatusAction(status: DeliveryStatus): void {
    if (!this.progressActions().some((action) => action === status)) return;
    const parcelId = this.selectedStop()?.parcelId;
    if (parcelId)
      this.courierService
        .updateStatus(parcelId, { status })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.clearForm());
  }
  markDeliveredAction(): void {
    if (this.blocked() || !this.allowedStatuses().includes('DELIVERED')) return;
    this.formError.set(null);
    const name = this.receivedBy();
    if (!name.trim() || name.length > 100 || name.includes('\u0000')) {
      this.formError.set('Enter the name of the person who took the parcel (up to 100 characters).');
      return;
    }
    if (this.deliveryCode().length > 10) {
      this.formError.set('The delivery code has at most 10 characters. Check it with the recipient.');
      return;
    }
    const photo = this.proofPhoto();
    if (!photo) {
      this.photoError.set('Take a photo of the parcel at the door before you mark it delivered.');
      return;
    }
    const parcelId = this.selectedStop()?.parcelId;
    if (parcelId)
      this.courierService
        .updateStatus(
          parcelId,
          {
            status: 'DELIVERED',
            recipientName: name,
            ...(this.deliveryCode() ? { otp: this.deliveryCode() } : {}),
          },
          photo,
        )
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.clearForm());
  }
  markFailedAction(): void {
    if (this.blocked() || !this.allowedStatuses().includes('FAILED')) return;
    this.formError.set(null);
    if (!FAILURE_REASONS.some((r) => r.code === this.failureReason())) {
      this.formError.set('Choose what happened, so the customer and dispatch know why.');
      return;
    }
    const parcelId = this.selectedStop()?.parcelId;
    if (parcelId)
      this.courierService
        .updateStatus(parcelId, {
          status: 'FAILED',
          failureReason: this.failureReason(),
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.clearForm());
  }
  private clearForm(): void {
    this.removePhoto();
    this.receivedBy.set('');
    this.deliveryCode.set('');
    this.failureReason.set('');
    this.formError.set(null);
    this.showFailedSection.set(false);
  }
}
