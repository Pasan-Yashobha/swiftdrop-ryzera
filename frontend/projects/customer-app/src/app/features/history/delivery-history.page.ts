import { HttpErrorResponse } from '@angular/common/http';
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
import { CustomerParcelSummary, ParcelStatus } from '../../core/models/parcel.model';
import {
  formatAmount,
  formatDate,
  formatWeight,
  friendlyError,
  sizeLabel,
  statusBadgeClass,
  statusLabel,
  STATUS_ORDER,
} from '../../core/util/format';

const PAGE_SIZE = 10;

@Component({
  selector: 'app-delivery-history-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './delivery-history.page.css',
  template: `
    <div class="container page">
      <header class="page-head">
        <div>
          <h1>My deliveries</h1>
          <p class="page-head__lead" aria-live="polite">{{ countLabel() }}</p>
        </div>
        <a routerLink="/book" class="btn btn-primary btn--arrow">Book a delivery</a>
      </header>

      <form class="toolbar" role="search" aria-label="Filter deliveries" novalidate (submit)="onSearchSubmit($event)">
        <div class="filter toolbar__search">
          <label class="field__label" for="history-search">Search</label>
          <input
            id="history-search"
            class="input"
            type="search"
            placeholder="e.g. SD260916RNB0E or Nimali"
            autocomplete="off"
            spellcheck="false"
            enterkeyhint="search"
            [value]="searchQuery()"
            (input)="onSearchInput($event)"
          />
        </div>
        <div class="filter">
          <label class="field__label" for="history-status">Status</label>
          <select id="history-status" class="input" [value]="selectedStatus()" (change)="onStatusSelect($event)">
            <option value="ALL" [selected]="selectedStatus() === 'ALL'">All statuses</option>
            @for (s of statuses; track s) {
              <option [value]="s" [selected]="selectedStatus() === s">{{ label(s) }}</option>
            }
          </select>
        </div>
        <div class="toolbar__actions">
          <button type="submit" class="btn btn-secondary" [disabled]="loading()">Search</button>
          @if (hasFilters()) {
            <button type="button" class="btn btn-ghost" (click)="clearFilters()">Clear</button>
          }
        </div>
      </form>

      <div>
        @if (isUnauthorized()) {
          <div class="alert alert--warning" role="alert">
            <div class="stack stack-3">
              <div><strong>Sign in to see your deliveries</strong>Your session has ended. Sign in again to continue.</div>
              <div><a routerLink="/login" [queryParams]="{ returnUrl: '/history' }" class="btn btn-secondary btn-sm">Sign in</a></div>
            </div>
          </div>
        } @else if (error(); as err) {
          <div class="alert alert--danger" role="alert">
            <div class="stack stack-3">
              <div><strong>We could not load your deliveries</strong>{{ err }}</div>
              <div><button type="button" class="btn btn-secondary btn-sm" (click)="loadDeliveries()">Retry</button></div>
            </div>
          </div>
        } @else if (loading()) {
          <div class="table-wrap" aria-busy="true">
            <span class="visually-hidden">Loading your deliveries</span>
            @for (row of skeletonRows; track row) {
              <div class="skeleton-row">
                <span class="skeleton"></span>
                <span class="skeleton"></span>
                <span class="skeleton"></span>
              </div>
            }
          </div>
        } @else if (parcels().length === 0) {
          <div class="empty">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#package-open" /></svg>
            @if (hasFilters()) {
              <h2 class="card__title">No deliveries match</h2>
              <p>Try another tracking number or name, or show every status.</p>
              <button type="button" class="btn btn-secondary" (click)="clearFilters()">Clear filters</button>
            } @else {
              <h2 class="card__title">No deliveries yet</h2>
              <p>Book your first parcel and it will show up here.</p>
              <a routerLink="/book" class="btn btn-primary">Book a delivery</a>
            }
          </div>
        } @else {
          <div class="table-wrap" role="region" aria-label="Deliveries" tabindex="0">
            <table class="table table--stacked">
              <thead>
                <tr>
                  <th scope="col">Tracking number</th>
                  <th scope="col">Booked</th>
                  <th scope="col">Recipient</th>
                  <th scope="col">Route</th>
                  <th scope="col">Parcel</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Price (LKR)</th>
                  <th scope="col"><span class="visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (parcel of parcels(); track parcel.id) {
                  <tr>
                    <th scope="row"><span class="ref">{{ parcel.trackingNumber }}</span></th>
                    <td data-label="Booked">{{ date(parcel.createdAt) }}</td>
                    <td data-label="Recipient">{{ parcel.recipientName }}</td>
                    <td data-label="Route">{{ parcel.pickupCity }} to {{ parcel.dropoffCity }}</td>
                    <td data-label="Parcel">{{ size(parcel.size) }}, {{ weight(parcel.weightKg) }}</td>
                    <td data-label="Status"><span class="badge badge--dot" [class]="badge(parcel.status)">{{ label(parcel.status) }}</span></td>
                    <td data-label="Price (LKR)" class="num">{{ amount(parcel.totalFee) }}</td>
                    <td>
                      <div class="table__actions">
                        <a [routerLink]="['/parcels', parcel.id]" class="btn btn-secondary btn-sm">
                          View<span class="visually-hidden"> {{ parcel.trackingNumber }}</span>
                        </a>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          @if (totalPages() > 1) {
            <nav class="pagination" aria-label="Pages">
              <span>Page {{ currentPage() + 1 }} of {{ totalPages() }}</span>
              <div class="cluster">
                <button
                  type="button"
                  class="btn btn-secondary"
                  [disabled]="currentPage() === 0 || loading()"
                  (click)="changePage(currentPage() - 1)"
                >
                  Previous
                </button>
                <button
                  type="button"
                  class="btn btn-secondary"
                  [disabled]="currentPage() >= totalPages() - 1 || loading()"
                  (click)="changePage(currentPage() + 1)"
                >
                  Next
                </button>
              </div>
            </nav>
          }
        }
      </div>
    </div>
  `,
})
export class DeliveryHistoryPage implements OnInit {
  private readonly parcelApi = inject(ParcelApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly statuses = STATUS_ORDER as readonly ParcelStatus[];
  protected readonly skeletonRows = [0, 1, 2, 3, 4];

  protected readonly parcels = signal<CustomerParcelSummary[]>([]);
  protected readonly searchQuery = signal('');
  protected readonly selectedStatus = signal<ParcelStatus | 'ALL'>('ALL');
  protected readonly currentPage = signal(0);
  protected readonly totalPages = signal(0);
  protected readonly totalElements = signal(0);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly isUnauthorized = signal(false);

  /** Filters that were applied to the list on screen. */
  private readonly appliedSearch = signal('');
  protected readonly hasFilters = computed(() => this.selectedStatus() !== 'ALL' || !!this.appliedSearch());

  protected readonly countLabel = computed(() => {
    if (this.loading() && this.totalElements() === 0) return 'Every parcel you have booked, newest first.';
    const n = this.totalElements();
    const noun = n === 1 ? 'delivery' : 'deliveries';
    return this.hasFilters() ? `${n} ${noun} match your filters.` : `${n} ${noun}, newest first.`;
  });

  protected readonly label = statusLabel;
  protected readonly badge = statusBadgeClass;
  protected readonly date = formatDate;
  protected readonly size = sizeLabel;
  protected readonly weight = formatWeight;
  protected readonly amount = formatAmount;

  ngOnInit(): void {
    this.loadDeliveries();
  }

  protected onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchQuery.set(input.value);
  }

  protected onSearchSubmit(event: Event): void {
    event.preventDefault();
    this.currentPage.set(0);
    this.loadDeliveries();
  }

  protected onStatusSelect(event: Event): void {
    this.onFilterChange((event.target as HTMLSelectElement).value as ParcelStatus | 'ALL');
  }

  protected onFilterChange(status: ParcelStatus | 'ALL'): void {
    this.selectedStatus.set(status);
    this.currentPage.set(0);
    this.loadDeliveries();
  }

  protected clearFilters(): void {
    this.searchQuery.set('');
    this.onFilterChange('ALL');
  }

  protected changePage(page: number): void {
    if (page >= 0 && (this.totalPages() === 0 || page < this.totalPages())) {
      this.currentPage.set(page);
      this.loadDeliveries();
    }
  }

  protected loadDeliveries(): void {
    this.loading.set(true);
    this.error.set(null);
    this.isUnauthorized.set(false);

    const statusParam =
      this.selectedStatus() !== 'ALL' ? (this.selectedStatus() as ParcelStatus) : undefined;
    const search = this.searchQuery().trim();
    this.appliedSearch.set(search);

    this.parcelApi
      .list({
        status: statusParam,
        search: search || undefined,
        page: this.currentPage(),
        size: PAGE_SIZE,
        sort: 'createdAt,desc',
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.parcels.set(page.content);
          this.currentPage.set(page.page);
          this.totalPages.set(page.totalPages);
          this.totalElements.set(page.totalElements);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (err instanceof HttpErrorResponse && (err.status === 401 || err.status === 403)) {
            this.isUnauthorized.set(true);
            return;
          }
          this.error.set(friendlyError(err, 'Check your connection and try again.'));
        },
      });
  }
}
