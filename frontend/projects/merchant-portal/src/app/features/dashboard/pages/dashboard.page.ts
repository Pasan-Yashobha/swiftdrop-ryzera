import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { OrderApi } from '../../../core/api/order.api';
import { AuthService } from '../../../core/auth/auth.service';
import { AppError, toAppError } from '../../../core/http/app-error';
import { MerchantStore } from '../../../core/merchant/merchant.store';
import { ORDER_STATUSES, Order, OrderStats, OrderStatus } from '../../../core/models/order.model';
import { WhenPipe } from '../../../shared/pipes/when.pipe';
import { ErrorAlert } from '../../../shared/ui/error-alert/error-alert';
import { Icon } from '../../../shared/ui/icon/icon';
import { StatusBadge, statusPresentation } from '../../../shared/ui/status-badge/status-badge';
import { firstName } from '../../../shared/util/present';
import { greetingFor } from '../../welcome/welcome.page';
import { OrdersChart } from '../components/orders-chart';

const RECENT_ORDER_COUNT = 5;

/** Colour group of a status in the "where orders stand" bar. The legend always spells the status out. */
export type StatusGroup = 'waiting' | 'moving' | 'delivered' | 'failed' | 'returning' | 'closed';

const STATUS_GROUPS: Readonly<Record<OrderStatus, StatusGroup>> = {
  PENDING: 'waiting',
  CREATED: 'waiting',
  ASSIGNED: 'moving',
  PICKED_UP: 'moving',
  IN_TRANSIT: 'moving',
  OUT_FOR_DELIVERY: 'moving',
  DELIVERED: 'delivered',
  FAILED: 'failed',
  RESCHEDULED: 'returning',
  RETURNED: 'returning',
  CANCELLED: 'closed',
};

/** Landing page: live order totals, the last seven days, where orders stand, and the newest orders. */
@Component({
  selector: 'app-dashboard-page',
  imports: [DecimalPipe, RouterLink, WhenPipe, ErrorAlert, Icon, StatusBadge, OrdersChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.css',
})
export class DashboardPage {
  protected readonly loading = signal(true);
  protected readonly error = signal<AppError | null>(null);
  protected readonly stats = signal<OrderStats | null>(null);
  protected readonly recentOrders = signal<readonly Order[]>([]);

  private readonly auth = inject(AuthService);
  private readonly merchant = inject(MerchantStore).merchant;

  /** "Good afternoon, Nimali." in Sri Lanka time. */
  protected readonly greeting = computed(() => {
    const name = firstName(this.auth.user()?.fullName);
    return name ? `${greetingFor()}, ${name}.` : `${greetingFor()}.`;
  });
  protected readonly businessName = computed(() => this.merchant()?.businessName ?? '');

  /** Orders per status in lifecycle order, with their share of all orders; empty statuses are left out. */
  protected readonly breakdown = computed(() => {
    const stats = this.stats();
    if (!stats || stats.total === 0) {
      return [];
    }
    return ORDER_STATUSES.map((status) => ({ status, count: stats.byStatus[status] ?? 0 }))
      .filter((entry) => entry.count > 0)
      .map((entry) => {
        const share = (entry.count / stats.total) * 100;
        return {
          ...entry,
          share,
          percent: share > 0 && share < 1 ? '<1%' : `${Math.round(share)}%`,
          label: statusPresentation(entry.status).label,
          group: STATUS_GROUPS[entry.status],
        };
      });
  });

  /** A merchant who has not created a live order yet gets next steps instead of empty charts. */
  protected readonly isNewMerchant = computed(
    () => this.stats()?.total === 0 && this.recentOrders().length === 0,
  );

  private readonly api = inject(OrderApi);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      stats: this.api.stats(),
      recent: this.api.list({ size: RECENT_ORDER_COUNT }),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ stats, recent }) => {
          this.stats.set(stats);
          this.recentOrders.set(recent.content);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(toAppError(error));
          this.loading.set(false);
        },
      });
  }
}
