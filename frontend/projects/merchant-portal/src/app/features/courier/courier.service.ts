import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, catchError, defer, finalize, from, map, mergeMap, of, switchMap, tap, timeout } from 'rxjs';
import { API_BASE_URL } from '../../core/config/app-config';
import { toAppError } from '../../core/http/app-error';
import { TrackingApi } from '../../core/tracking/tracking.api';
import { fieldLabel } from '../../shared/util/present';
import {
  AssignedDeliveryResponse,
  CourierProfileResponse,
  UpdateAvailabilityRequest,
  CourierTab,
  DeliveryStatusResponse,
  DeliveryStatusUpdateRequest,
  NEXT_STATUSES,
  RouteStop,
  StopRoute,
  statusLabel,
} from './courier.models';

@Injectable({ providedIn: 'root' })
export class CourierService {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tracking = inject(TrackingApi);
  private readonly url = `${inject(API_BASE_URL)}/courier/deliveries`;
  private readonly profileUrl = `${inject(API_BASE_URL)}/courier/profile`;
  readonly available = signal<boolean | null>(null);
  readonly availabilityLoading = signal(false);
  readonly availabilitySaving = signal(false);
  readonly availabilityError = signal<string | null>(null);
  readonly availabilityNotice = signal<string | null>(null);
  readonly availabilityBusy = computed(
    () => this.availabilityLoading() || this.availabilitySaving(),
  );
  private readonly locationUrl = `${inject(API_BASE_URL)}/courier/location`;
  reportLocation(lat: number, lng: number, recordedAt: string): Observable<void> {
    return this.http.post<void>(this.locationUrl, { lat, lng, recordedAt }).pipe(timeout(10000));
  }
  readonly stops = signal<RouteStop[]>([]);
  readonly selectedAssignmentId = signal<string | null>(null);
  readonly activeTab = signal<CourierTab>('today');
  readonly loading = signal(false);
  readonly submitting = signal(false);
  readonly needsRefresh = signal(false);
  readonly error = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly selectedStop = computed(
    () => this.stops().find((s) => s.assignmentId === this.selectedAssignmentId()) ?? null,
  );
  readonly totalCount = computed(() => this.stops().length);
  readonly completedCount = computed(
    () => this.stops().filter((s) => s.status === 'DELIVERED').length,
  );
  readonly failedCount = computed(() => this.stops().filter((s) => s.status === 'FAILED').length);
  readonly pendingCount = computed(
    () =>
      this.stops().filter((s) => !['DELIVERED', 'FAILED', 'REASSIGNED'].includes(s.status)).length,
  );
  readonly historyStops = computed(() =>
    this.stops().filter((s) => s.status === 'DELIVERED' || s.status === 'FAILED'),
  );
  readonly busy = computed(() => this.loading() || this.submitting());
  /** Pick-up and drop-off city per tracking number, filled in as the lookups return. */
  readonly routes = signal<Readonly<Record<string, StopRoute>>>({});
  private readonly routeLookups = new Set<string>();

  selectStop(stopNumber: number): void {
    if (!this.busy()) {
      this.selectedAssignmentId.set(
        this.stops().find((s) => s.stopNumber === stopNumber)?.assignmentId ?? null,
      );
      this.actionError.set(null);
      this.notice.set(null);
    }
  }
  setActiveTab(tab: CourierTab): void {
    this.activeTab.set(tab);
  }

  loadToday(): void {
    if (this.busy()) return;
    this.loading.set(true);
    this.error.set(null);
    this.actionError.set(null);
    this.stops.set([]);
    this.http
      .get<AssignedDeliveryResponse[]>(`${this.url}/today`)
      .pipe(
        tap((rows) => {
          this.replaceStops(rows);
          this.needsRefresh.set(false);
        }),
        catchError((error) => {
          this.error.set(this.message(error));
          return EMPTY;
        }),
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  /** No automatic mutation retry: a network failure may follow a committed update. */
  updateStatus(
    parcelId: string,
    request: DeliveryStatusUpdateRequest,
    photo?: File,
  ): Observable<DeliveryStatusResponse | null> {
    return defer(() => {
      if (this.busy() || this.needsRefresh()) return EMPTY;
      const current = this.selectedStop();
      if (
        !current ||
        current.parcelId !== parcelId ||
        !NEXT_STATUSES[current.status]?.includes(request.status)
      ) {
        this.actionError.set(
          'That step is not possible for this parcel right now. Refresh your route.',
        );
        return EMPTY;
      }
      this.submitting.set(true);
      this.actionError.set(null);
      this.notice.set(null);
      let body: DeliveryStatusUpdateRequest | FormData = request;
      if (photo) {
        const form = new FormData();
        form.append('status', request.status);
        if (request.recipientName !== undefined)
          form.append('recipientName', request.recipientName);
        if (request.otp !== undefined) form.append('otp', request.otp);
        if (request.failureReason !== undefined)
          form.append('failureReason', request.failureReason);
        form.append('proofPhoto', photo, photo.name);
        body = form; // Browser sets the multipart boundary; never set Content-Type here.
      }
      return this.http
        .patch<DeliveryStatusResponse>(`${this.url}/${encodeURIComponent(parcelId)}/status`, body, {
          observe: 'response',
        })
        .pipe(
          switchMap((response) => {
            const result = response.body;
            this.notice.set(
              result
                ? `Saved: ${result.trackingNo ?? current.trackingNo ?? 'the parcel'} is now ${statusLabel(result.status).toLowerCase()}.`
                : 'Saved. Your route is being updated.',
            );
            return this.http.get<AssignedDeliveryResponse[]>(`${this.url}/today`).pipe(
              tap((rows) => {
                this.replaceStops(rows);
                this.needsRefresh.set(false);
              }),
              map(() => result),
              catchError(() => {
                this.needsRefresh.set(true);
                this.actionError.set(
                  'The update was saved, but your route could not be reloaded. Refresh it before your next step.',
                );
                return of(result);
              }),
            );
          }),
          catchError((error) => {
            const appError = toAppError(error);
            const status = appError.status;
            this.needsRefresh.set(
              status === 0 ||
                status === 401 ||
                status === 403 ||
                status === 404 ||
                status === 409 ||
                appError.code === 'IDEMPOTENCY_KEY_REUSED' ||
                status >= 500,
            );
            this.actionError.set(this.message(error, true));
            return EMPTY;
          }),
          finalize(() => this.submitting.set(false)),
          takeUntilDestroyed(this.destroyRef),
        );
    });
  }

  loadAvailability(): void {
    if (this.availabilityBusy()) return;
    this.availabilityLoading.set(true);
    this.availabilityError.set(null);
    this.availabilityNotice.set(null);
    // Unknown until read successfully; never default to available.
    this.available.set(null);
    this.http
      .get<CourierProfileResponse>(this.profileUrl)
      .pipe(
        tap((profile) => this.acceptAvailability(profile)),
        catchError((error) => {
          this.availabilityError.set(this.availabilityMessage(error));
          return EMPTY;
        }),
        finalize(() => this.availabilityLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  setAvailability(available: boolean): void {
    if (this.availabilityBusy() || this.available() === null || this.available() === available)
      return;
    this.availabilitySaving.set(true);
    this.availabilityError.set(null);
    this.availabilityNotice.set(null);
    const request: UpdateAvailabilityRequest = { available };
    this.http
      .patch<CourierProfileResponse>(`${this.profileUrl}/availability`, request)
      .pipe(
        switchMap(() =>
          this.http.get<CourierProfileResponse>(this.profileUrl).pipe(
            tap((profile) => {
              this.acceptAvailability(profile);
              this.availabilityNotice.set(
                profile.isAvailable ? 'You are on duty.' : 'You are off duty.',
              );
            }),
            catchError(() => {
              this.available.set(null);
              this.availabilityError.set(
                'Your change was sent, but we could not confirm it. Reload to see whether you are on duty.',
              );
              return EMPTY;
            }),
          ),
        ),
        catchError((error) => {
          const status = toAppError(error).status;
          if (
            status === 0 ||
            status === 401 ||
            status === 403 ||
            status === 404 ||
            status === 409 ||
            status >= 500
          ) {
            this.available.set(null);
          }
          this.availabilityError.set(this.availabilityMessage(error, true));
          return EMPTY;
        }),
        finalize(() => this.availabilitySaving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private acceptAvailability(profile: CourierProfileResponse): void {
    if (!profile || typeof profile.isAvailable !== 'boolean') {
      throw new Error('Unexpected Courier profile response');
    }
    this.available.set(profile.isAvailable);
  }

  private availabilityMessage(error: unknown, mutation = false): string {
    const e = toAppError(error);
    if (e.status === 401) return 'Your session has expired. Please sign in again.';
    if (e.status === 403) return 'Your account cannot change whether you are on duty.';
    if (e.status === 404)
      return 'Your courier profile is not set up yet. Ask your dispatcher or administrator.';
    if (e.status === 0 || e.status >= 500)
      return mutation
        ? 'We could not confirm the change. Reload before you try again.'
        : 'Could not load whether you are on duty. Check your connection and try again.';
    return this.plain(e.message, e.details);
  }

  private replaceStops(rows: AssignedDeliveryResponse[]): void {
    const stops = rows.map((row, index) => ({ ...row, stopNumber: index + 1 }));
    this.stops.set(stops);
    if (!stops.some((s) => s.assignmentId === this.selectedAssignmentId())) {
      // Start with the first stop that still needs the rider, not a finished one.
      const next = stops.find((s) => !['DELIVERED', 'FAILED', 'REASSIGNED'].includes(s.status));
      this.selectedAssignmentId.set((next ?? stops[0])?.assignmentId ?? null);
    }
    this.lookUpRoutes(stops);
  }

  /**
   * Reads where each parcel goes (pick-up and drop-off city) from the public tracking view, once per tracking
   * number. Purely presentational: a failed lookup leaves the stop without a route line.
   */
  private lookUpRoutes(stops: RouteStop[]): void {
    const known = this.routes();
    const missing = [...new Set(stops.map((s) => s.trackingNo).filter((t): t is string => !!t))].filter(
      (trackingNo) => !this.routeLookups.has(trackingNo) && !known[trackingNo],
    );
    if (missing.length === 0) return;
    missing.forEach((trackingNo) => this.routeLookups.add(trackingNo));
    from(missing)
      .pipe(
        mergeMap(
          (trackingNo) =>
            this.tracking.get(trackingNo).pipe(
              map((view) => ({
                trackingNo,
                route: { from: view.origin?.city ?? null, to: view.destination?.city ?? null },
              })),
              catchError(() => EMPTY),
            ),
          3,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ trackingNo, route }) =>
        this.routes.update((routes) => ({ ...routes, [trackingNo]: route })),
      );
  }

  private message(error: unknown, mutation = false): string {
    const e = toAppError(error);
    if (e.status === 401) return 'Your session has expired. Please sign in again.';
    if (e.status === 403)
      return 'This parcel is no longer on your route. Refresh your route or ask your dispatcher.';
    if (e.status === 409 && e.code === 'COURIER_MISMATCH')
      return 'This parcel is assigned to another rider. Refresh your route and ask your dispatcher.';
    if (e.status === 409 && e.code === 'IDEMPOTENCY_KEY_IN_USE')
      return 'An earlier update for this parcel is still being saved. Refresh your route to see whether it went through before you try again.';
    if (e.status === 422 && e.code === 'IDEMPOTENCY_KEY_REUSED')
      return 'This parcel already has a different update saved. Refresh your route and ask your dispatcher before you try again.';
    if (e.status === 409)
      return 'This step is no longer possible; the parcel may have changed. Refresh your route and try again.';
    if (e.status === 0)
      return mutation
        ? 'The connection dropped, so we do not know whether the update was saved. Refresh your route before you try again.'
        : 'We could not reach SwiftDrop. Check your connection and try again.';
    if (e.status >= 500)
      return mutation
        ? 'SwiftDrop could not confirm this update. Refresh your route before you try again.'
        : 'Your route could not be loaded right now. Try again in a minute.';
    return this.plain(e.message, e.details);
  }

  private plain(message: string, details: readonly { field: string; message: string }[]): string {
    return [message, ...details.map((d) => `${fieldLabel(d.field)}: ${d.message}`)].join(' ');
  }
}
