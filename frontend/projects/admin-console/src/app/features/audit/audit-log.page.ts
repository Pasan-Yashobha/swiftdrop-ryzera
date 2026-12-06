import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { AuditAdminApi } from '../../core/api/audit-admin.api';
import { UserAdminApi } from '../../core/api/user-admin.api';
import { AppError, toAppError } from '../../core/http/app-error';
import {
  AUDIT_ENTITY_TYPES,
  AuditFilters,
  AuditLog,
  ChainVerification,
} from '../../core/models/audit.model';
import { PageResponse } from '../../core/models/page.model';
import { AdminUser } from '../../core/models/user.model';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Pagination } from '../../shared/ui/pagination/pagination';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { dateRangeValidator, endOfDayUtc, startOfDayUtc } from '../../shared/util/date-range';
import { formatDateTime, formatTime, plural } from '../../shared/util/format';
import { AUDIT_ACTION_OPTIONS, auditActionLabel, entityTypeLabel } from '../../shared/util/labels';
import { AuditDetailDialog } from './audit-detail-dialog';
import { actorLine, PeopleDirectory, subjectLine } from './audit-people';

export const AUDIT_PAGE_SIZE = 20;
/** How many accounts are fetched once to put names on the records. */
export const PEOPLE_LOOKUP_SIZE = 200;

/** /admin/audit: who did what and when, with filters, record details and an integrity check of the whole log. */
@Component({
  selector: 'app-audit-log-page',
  imports: [ReactiveFormsModule, Pagination, ErrorAlert, EmptyState, TableSkeleton, AuditDetailDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audit-log.page.html',
  styleUrls: ['../console-page.css', './audit-log.page.css'],
})
export class AuditLogPage {
  protected readonly entityTypes = AUDIT_ENTITY_TYPES;
  protected readonly actions = AUDIT_ACTION_OPTIONS;
  protected readonly actionLabel = auditActionLabel;
  protected readonly entityLabel = entityTypeLabel;
  protected readonly dateTime = formatDateTime;

  protected readonly filters = new FormGroup(
    {
      action: new FormControl('', { nonNullable: true }),
      actor: new FormControl('', { nonNullable: true }),
      entityType: new FormControl('', { nonNullable: true }),
      entityId: new FormControl('', { nonNullable: true }),
      from: new FormControl('', { nonNullable: true }),
      to: new FormControl('', { nonNullable: true }),
    },
    { validators: dateRangeValidator() },
  );

  protected readonly result = signal<PageResponse<AuditLog> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);
  protected readonly dateRangeError = signal(false);

  protected readonly verification = signal<ChainVerification | null>(null);
  protected readonly verifying = signal(false);
  protected readonly verifyError = signal<AppError | null>(null);

  /** Accounts by id. Empty until loaded (or when they cannot be loaded): records then say "An account". */
  protected readonly people = signal<PeopleDirectory>(new Map());
  /** The accounts offered in the "Done by" filter, by name. */
  protected readonly peopleOptions = signal<readonly AdminUser[]>([]);

  /** Filters behind the list on screen. */
  protected readonly applied = signal<AuditFilters>({});
  protected readonly hasFilters = computed(() => Object.values(this.applied()).some((value) => !!value));
  protected readonly countLabel = computed(() => {
    const page = this.result();
    if (!page) {
      return '';
    }
    const total = plural(page.totalElements, 'record');
    return this.hasFilters() ? `${total} match these filters` : total;
  });
  /** The rows in words: what happened, who did it and what it concerned. */
  protected readonly rows = computed(() => {
    const people = this.people();
    return (this.result()?.content ?? []).map((entry) => ({
      entry,
      what: auditActionLabel(entry.action),
      who: actorLine(entry, people),
      subject: subjectLine(entry, people),
    }));
  });
  protected readonly verifiedAt = computed(() => formatTime(this.verification()?.verifiedAt));

  private readonly detail = viewChild.required(AuditDetailDialog);
  private readonly api = inject(AuditAdminApi);
  private readonly users = inject(UserAdminApi);
  private pageIndex = 0;
  private request: Subscription | null = null;
  private verifyRequest: Subscription | null = null;

  constructor() {
    const peopleRequest = this.users.list({ page: 0, size: PEOPLE_LOOKUP_SIZE }).subscribe({
      next: (page) => {
        this.people.set(new Map(page.content.map((user) => [user.id, user])));
        this.peopleOptions.set(
          [...page.content].sort((a, b) => a.fullName.localeCompare(b.fullName)),
        );
      },
      // Names are a nicety: without them the records still load and read "An account".
      error: () => this.people.set(new Map()),
    });
    inject(DestroyRef).onDestroy(() => {
      peopleRequest.unsubscribe();
      this.request?.unsubscribe();
      this.verifyRequest?.unsubscribe();
    });
    this.load();
  }

  protected applyFilters(): void {
    if (this.filters.invalid) {
      this.filters.markAllAsTouched();
      this.dateRangeError.set(this.filters.hasError('dateRange'));
      return;
    }
    this.dateRangeError.set(false);
    const value = this.filters.getRawValue();
    this.applied.set({
      action: value.action.trim() || null,
      actor: value.actor.trim() || null,
      entityType: value.entityType || null,
      entityId: value.entityId.trim() || null,
      from: startOfDayUtc(value.from),
      to: endOfDayUtc(value.to),
    });
    this.pageIndex = 0;
    this.load();
  }

  protected resetFilters(): void {
    this.filters.reset();
    this.dateRangeError.set(false);
    this.applied.set({});
    this.pageIndex = 0;
    this.load();
  }

  protected goToPage(page: number): void {
    this.pageIndex = page;
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api
      .list({ ...this.applied(), page: this.pageIndex, size: AUDIT_PAGE_SIZE })
      .subscribe({
        next: (page) => {
          this.result.set(page);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(toAppError(error));
          this.loading.set(false);
        },
      });
  }

  /** Asks the server to re-check every record against the one before it and shows where it breaks, if it does. */
  protected verifyChain(): void {
    this.verifyRequest?.unsubscribe();
    this.verifying.set(true);
    this.verifyError.set(null);
    this.verification.set(null);
    this.verifyRequest = this.api.verify().subscribe({
      next: (result) => {
        this.verification.set(result);
        this.verifying.set(false);
      },
      error: (error: unknown) => {
        this.verifyError.set(toAppError(error));
        this.verifying.set(false);
      },
    });
  }

  protected openDetail(entry: AuditLog, trigger: HTMLElement | null = null): void {
    this.detail().open(entry, this.people(), trigger);
  }

  /** Mouse convenience: a click anywhere on a row opens it, except on the row's own buttons. */
  protected onRowClick(event: MouseEvent, entry: AuditLog): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a')) {
      return;
    }
    this.openDetail(entry);
  }
}
