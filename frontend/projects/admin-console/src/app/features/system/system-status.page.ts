import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { SystemAdminApi } from '../../core/api/system-admin.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { ServiceHealth } from '../../core/models/system.model';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { StatusBadge } from '../../shared/ui/status-badge/status-badge';
import { formatTime } from '../../shared/util/format';
import { platformPart } from '../../shared/util/labels';

/** The page checks again this often (the gateway caches its answer for 10 seconds). */
export const REFRESH_INTERVAL_MS = 15_000;

/** One platform part as the page shows it: a human name, what it does, and how it answered. */
export interface PlatformPartStatus {
  key: string;
  name: string;
  role: string;
  status: string;
  working: boolean;
  responseMs: number;
}

/** /admin/system: is every part of SwiftDrop working? One call to the gateway checks all of them. */
@Component({
  selector: 'app-system-status-page',
  imports: [StatusBadge, ErrorAlert, EmptyState, TableSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './system-status.page.html',
  styleUrls: ['../console-page.css', './system-status.page.css'],
})
export class SystemStatusPage {
  protected readonly services = signal<ServiceHealth[] | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);
  protected readonly checkedAt = signal<Date | null>(null);

  /** The parts with a problem first, then the rest, each group in alphabetical order of its name. */
  protected readonly parts = computed<PlatformPartStatus[]>(() =>
    (this.services() ?? [])
      .map((service) => {
        const part = platformPart(service.service);
        return {
          key: service.service,
          name: part.name,
          role: part.role,
          status: service.status,
          working: service.status === 'UP',
          responseMs: service.responseMs,
        };
      })
      .sort((a, b) => Number(a.working) - Number(b.working) || a.name.localeCompare(b.name)),
  );
  protected readonly total = computed(() => this.parts().length);
  protected readonly upCount = computed(() => this.parts().filter((part) => part.working).length);
  protected readonly downCount = computed(() => this.total() - this.upCount());
  protected readonly allUp = computed(() => this.total() > 0 && this.downCount() === 0);
  protected readonly headline = computed(() => {
    if (this.allUp()) {
      return 'Everything is working';
    }
    const down = this.downCount();
    return down === 1 ? '1 part needs attention' : `${down} parts need attention`;
  });
  protected readonly checkedLabel = computed(() => {
    const at = this.checkedAt();
    return at ? `Last checked at ${formatTime(at)}` : '';
  });

  private readonly api = inject(SystemAdminApi);
  private request: Subscription | null = null;

  constructor() {
    const timer = setInterval(() => this.load(), REFRESH_INTERVAL_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.request?.unsubscribe();
    });
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api.health().subscribe({
      next: (services) => {
        this.services.set(services);
        this.checkedAt.set(new Date());
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }

  protected speed(ms: number): string {
    if (ms >= 1000) {
      return `Answered in ${(ms / 1000).toFixed(1)} s`;
    }
    return `Answered in ${ms} ms`;
  }
}
