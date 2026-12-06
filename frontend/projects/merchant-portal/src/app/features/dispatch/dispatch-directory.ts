import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, catchError, from, map, mergeMap } from 'rxjs';
import { PricingApi } from '../../core/api/pricing.api';
import { AuthService } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/app-config';
import { UnassignedParcel } from '../../core/models/dispatch.model';
import { TrackingApi } from '../../core/tracking/tracking.api';

/** What the console can say about a parcel besides its id. Every field may still be unknown. */
export interface ParcelFacts {
  trackingNumber: string | null;
  recipient: string | null;
  from: string | null;
  to: string | null;
}

interface ParcelDetail {
  trackingNumber?: string | null;
  recipient?: { name?: string | null } | null;
  pickup?: { city?: string | null } | null;
  dropoff?: { city?: string | null } | null;
}

interface UserPage {
  content?: { id: string; fullName?: string | null }[];
}

/** Parallel lookups at most; the console can hold fifty parcels. */
const CONCURRENCY = 4;

/**
 * Turns the ids the dispatch API returns into words people read: zone names (pricing zones), courier names
 * (administrators only: the identity directory is admin-only) and parcel facts (tracking number, recipient and
 * cities: the full parcel for administrators, the public tracking view for dispatchers). Lookups are cached and
 * purely presentational: when one fails the console falls back to neutral wording, never to an id.
 */
@Injectable()
export class DispatchDirectory {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly pricing = inject(PricingApi);
  private readonly tracking = inject(TrackingApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(API_BASE_URL);

  readonly zones = signal<Readonly<Record<string, string>>>({});
  readonly courierNames = signal<Readonly<Record<string, string>>>({});
  readonly parcels = signal<Readonly<Record<string, ParcelFacts>>>({});

  private zonesRequested = false;
  private couriersRequested = false;
  private readonly requested = new Set<string>();

  private get isAdmin(): boolean {
    return this.auth.role() === 'ADMIN';
  }

  loadZones(): void {
    if (this.zonesRequested) return;
    this.zonesRequested = true;
    this.pricing
      .activeZones()
      .pipe(
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        const names: Record<string, string> = {};
        for (const zone of page?.items ?? []) {
          names[zone.id] = zone.name;
        }
        this.zones.set(names);
      });
  }

  /** Courier names come from the identity directory, which only administrators may read. */
  loadCourierNames(): void {
    if (this.couriersRequested || !this.isAdmin) return;
    this.couriersRequested = true;
    this.http
      .get<UserPage>(`${this.api}/admin/users`, { params: { role: 'COURIER', size: 200 } })
      .pipe(
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        const names: Record<string, string> = {};
        for (const user of page?.content ?? []) {
          if (user.fullName?.trim()) {
            names[user.id] = user.fullName.trim();
          }
        }
        this.courierNames.set(names);
      });
  }

  /** Remembers what the waiting list already says, then fills in recipient and cities. */
  rememberWaiting(parcels: readonly UnassignedParcel[]): void {
    this.parcels.update((known) => {
      const next = { ...known };
      for (const parcel of parcels) {
        const current = next[parcel.parcelId];
        next[parcel.parcelId] = {
          trackingNumber: parcel.trackingNumber ?? current?.trackingNumber ?? null,
          recipient: current?.recipient ?? null,
          from: current?.from ?? parcel.pickupArea ?? null,
          to: current?.to ?? null,
        };
      }
      return next;
    });
    this.lookUp(parcels.map((parcel) => parcel.parcelId));
  }

  /** Fills in the facts for parcels the console only knows by id (the assignment log). */
  lookUp(parcelIds: readonly string[]): void {
    const missing = [...new Set(parcelIds)].filter((id) => !this.requested.has(id));
    if (missing.length === 0) return;
    const admin = this.isAdmin;
    const work = missing
      .map((id) => ({ id, trackingNumber: this.parcels()[id]?.trackingNumber ?? null }))
      // A dispatcher can only look a parcel up by its tracking number.
      .filter((item) => admin || item.trackingNumber);
    work.forEach((item) => this.requested.add(item.id));
    if (work.length === 0) return;
    from(work)
      .pipe(
        mergeMap(
          (item) =>
            (admin ? this.fromParcel(item.id) : this.fromTracking(item.trackingNumber as string)).pipe(
              map((facts) => ({ id: item.id, facts })),
              catchError(() => EMPTY),
            ),
          CONCURRENCY,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ id, facts }) =>
        this.parcels.update((known) => {
          const current = known[id];
          return {
            ...known,
            [id]: {
              trackingNumber: facts.trackingNumber ?? current?.trackingNumber ?? null,
              recipient: facts.recipient ?? current?.recipient ?? null,
              from: facts.from ?? current?.from ?? null,
              to: facts.to ?? current?.to ?? null,
            },
          };
        }),
      );
  }

  private fromParcel(parcelId: string): Observable<ParcelFacts> {
    return this.http.get<ParcelDetail>(`${this.api}/parcels/${encodeURIComponent(parcelId)}`).pipe(
      map((detail) => ({
        trackingNumber: detail?.trackingNumber ?? null,
        recipient: detail?.recipient?.name?.trim() || null,
        from: detail?.pickup?.city ?? null,
        to: detail?.dropoff?.city ?? null,
      })),
    );
  }

  private fromTracking(trackingNumber: string): Observable<ParcelFacts> {
    return this.tracking.get(trackingNumber).pipe(
      map((view) => ({
        trackingNumber,
        recipient: null,
        from: view?.origin?.city ?? null,
        to: view?.destination?.city ?? null,
      })),
    );
  }
}
