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
import { RouterLink } from '@angular/router';
import { ParcelApi } from '../../core/api/parcel.api';
import { AuthService } from '../../core/auth/auth.service';
import { CustomerParcelSummary } from '../../core/models/parcel.model';
import {
  firstName,
  formatAmount,
  formatDate,
  formatWeight,
  friendlyError,
  isActiveStatus,
  progressIndex,
  PROGRESS_STAGES,
  sizeLabel,
  statusBadgeClass,
  statusLabel,
} from '../../core/util/format';

/** Greeting for the hour of the day. */
export function greetingFor(date: Date): string {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './dashboard.page.css',
  template: `
    <div class="container page">
      <header class="page-head">
        <div>
          <h1>{{ greeting() }}</h1>
          <p class="page-head__lead">Book a rider, follow what is on the way and find past deliveries.</p>
        </div>
      </header>

      <section class="actions" aria-label="Quick actions">
        <a class="action action--main" routerLink="/book">
          <svg class="icon" aria-hidden="true"><use href="img/icons.svg#package" /></svg>
          <span class="action__title">Book a delivery</span>
          <span class="action__text">Enter two addresses, see the price, confirm.</span>
        </a>
        <a class="action" routerLink="/track">
          <svg class="icon" aria-hidden="true"><use href="img/icons.svg#package-search" /></svg>
          <span class="action__title">Track a parcel</span>
          <span class="action__text">Look up any tracking number.</span>
        </a>
        <a class="action" routerLink="/history">
          <svg class="icon" aria-hidden="true"><use href="img/icons.svg#history" /></svg>
          <span class="action__title">My deliveries</span>
          <span class="action__text">Search, filter and open every booking.</span>
        </a>
      </section>

      @if (loading()) {
        <div class="stack" aria-busy="true" aria-live="polite">
          <span class="visually-hidden">Loading your deliveries</span>
          <div class="skeleton skeleton--title"></div>
          <div class="active-grid">
            <div class="skeleton skeleton--card"></div>
            <div class="skeleton skeleton--card"></div>
          </div>
        </div>
      } @else if (error(); as err) {
        <div class="alert alert--danger" role="alert">
          <div class="stack stack-3">
            <div><strong>We could not load your deliveries</strong>{{ err }}</div>
            <div><button type="button" class="btn btn-secondary btn-sm" (click)="load()">Try again</button></div>
          </div>
        </div>
      } @else if (parcels().length === 0) {
        <div class="empty">
          <svg class="icon" aria-hidden="true"><use href="img/icons.svg#package-open" /></svg>
          <h2 class="card__title">No deliveries yet</h2>
          <p>Book your first parcel and it will show up here.</p>
          <a class="btn btn-primary" routerLink="/book">Book a delivery</a>
        </div>
      } @else {
        <section class="stack stack-5" aria-labelledby="active-title">
          <div class="section-row">
            <h2 id="active-title">On the way</h2>
            <span class="muted small">{{ activeLabel() }}</span>
          </div>
          @if (active().length === 0) {
            <p class="muted">Nothing is on the way right now. New bookings appear here until they are delivered.</p>
          } @else {
            <div class="active-grid">
              @for (parcel of active(); track parcel.id) {
                <article class="card delivery">
                  <div class="delivery__head">
                    <div>
                      <a class="delivery__ref ref" [routerLink]="['/parcels', parcel.id]">{{ parcel.trackingNumber }}</a>
                      <p class="muted small">{{ parcel.pickupCity }} to {{ parcel.dropoffCity }}, for {{ parcel.recipientName }}</p>
                    </div>
                    <span class="badge badge--dot" [class]="badge(parcel.status)">{{ label(parcel.status) }}</span>
                  </div>
                  @if (progress(parcel.status); as step) {
                    <ol class="progress-steps" [attr.aria-label]="'Progress of ' + parcel.trackingNumber">
                      @for (stage of stages; track stage; let i = $index) {
                        <li [class.is-done]="i < step.index || step.done" [class.is-current]="i === step.index && !step.done">
                          {{ stage }}
                        </li>
                      }
                    </ol>
                  }
                  <div>
                    <a class="link-arrow" [routerLink]="['/parcels', parcel.id]">View delivery</a>
                  </div>
                </article>
              }
            </div>
          }
        </section>

        <section class="stack stack-5" aria-labelledby="recent-title">
          <div class="section-row">
            <h2 id="recent-title">Recent deliveries</h2>
            <a class="link-arrow" routerLink="/history">All deliveries</a>
          </div>
          <div class="table-wrap" role="region" aria-labelledby="recent-title" tabindex="0">
            <table class="table table--stacked">
              <thead>
                <tr>
                  <th scope="col">Tracking number</th>
                  <th scope="col">Booked</th>
                  <th scope="col">Route</th>
                  <th scope="col">Parcel</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Price (LKR)</th>
                  <th scope="col"><span class="visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (parcel of recent(); track parcel.id) {
                  <tr>
                    <th scope="row"><span class="ref">{{ parcel.trackingNumber }}</span></th>
                    <td data-label="Booked">{{ date(parcel.createdAt) }}</td>
                    <td data-label="Route">{{ parcel.pickupCity }} to {{ parcel.dropoffCity }}</td>
                    <td data-label="Parcel">{{ size(parcel.size) }}, {{ weight(parcel.weightKg) }}</td>
                    <td data-label="Status"><span class="badge badge--dot" [class]="badge(parcel.status)">{{ label(parcel.status) }}</span></td>
                    <td data-label="Price (LKR)" class="num">{{ amount(parcel.totalFee) }}</td>
                    <td>
                      <div class="table__actions">
                        <a class="btn btn-secondary btn-sm" [routerLink]="['/parcels', parcel.id]">
                          View<span class="visually-hidden"> {{ parcel.trackingNumber }}</span>
                        </a>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    </div>
  `,
})
export class DashboardPage implements OnInit {
  private readonly parcelApi = inject(ParcelApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly stages = PROGRESS_STAGES;
  protected readonly parcels = signal<CustomerParcelSummary[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly greeting = computed(() => {
    const name = firstName(this.auth.user()?.fullName);
    const hello = greetingFor(new Date());
    return name ? `${hello}, ${name}` : hello;
  });

  /** Deliveries that have not reached an end state, newest first (up to six). */
  protected readonly active = computed(() => this.parcels().filter((p) => isActiveStatus(p.status)).slice(0, 6));
  protected readonly recent = computed(() => this.parcels().slice(0, 5));
  protected readonly activeLabel = computed(() => {
    const n = this.active().length;
    return n === 1 ? '1 delivery' : `${n} deliveries`;
  });

  protected readonly label = statusLabel;
  protected readonly badge = statusBadgeClass;
  protected readonly date = formatDate;
  protected readonly size = sizeLabel;
  protected readonly weight = formatWeight;
  protected readonly amount = formatAmount;

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.parcelApi
      .list({ size: 20, sort: 'createdAt,desc' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.parcels.set(page.content ?? []);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(friendlyError(err, 'Check your connection and try again.'));
        },
      });
  }

  protected progress(status: string): { index: number; done: boolean } | null {
    const index = progressIndex(status);
    return index === null ? null : { index, done: status === 'DELIVERED' };
  }
}
