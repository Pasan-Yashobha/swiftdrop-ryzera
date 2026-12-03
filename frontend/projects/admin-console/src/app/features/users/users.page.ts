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
import { UserAdminApi } from '../../core/api/user-admin.api';
import { AuthService } from '../../core/auth/auth.service';
import { AppError, toAppError } from '../../core/http/app-error';
import { UserRole } from '../../core/models/auth.model';
import { PageResponse } from '../../core/models/page.model';
import { AdminUser, USER_ROLES, UserFilters } from '../../core/models/user.model';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Pagination } from '../../shared/ui/pagination/pagination';
import { Spinner } from '../../shared/ui/spinner/spinner';
import { ToastService } from '../../shared/ui/toast/toast.service';

export const USER_PAGE_SIZE = 20;

/**
 * Admin: user accounts (Identity). Lists the accounts with a role filter and a search, changes a role after a
 * confirmation and clears a sign-in lockout. Identity has no activate or deactivate call, so those are not offered.
 */
@Component({
  selector: 'app-users-page',
  imports: [ReactiveFormsModule, ConfirmDialog, EmptyState, ErrorAlert, Pagination, Spinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './users.page.html',
  styleUrls: ['../route-board.css'],
})
export class UsersPage {
  protected readonly roles = USER_ROLES;

  protected readonly filters = new FormGroup({
    role: new FormControl<UserRole | ''>('', { nonNullable: true }),
    search: new FormControl('', { nonNullable: true }),
  });

  protected readonly result = signal<PageResponse<AdminUser> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);
  /** Ids of the rows with a change in flight. */
  protected readonly busy = signal<ReadonlySet<string>>(new Set());

  private readonly api = inject(UserAdminApi);
  private readonly toasts = inject(ToastService);
  private readonly auth = inject(AuthService);
  /** Identity refuses to demote the signed-in admin, so that account's role is not offered for change. */
  protected readonly currentUserId = computed(() => this.auth.user()?.id ?? null);
  private readonly confirm = viewChild.required(ConfirmDialog);
  private applied: UserFilters = {};
  private pageIndex = 0;
  private request: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
    this.load();
  }

  protected applyFilters(): void {
    const value = this.filters.getRawValue();
    this.applied = { role: value.role || null, search: value.search.trim() || null };
    this.pageIndex = 0;
    this.load();
  }

  protected resetFilters(): void {
    this.filters.reset();
    this.applied = {};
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
      .list({ ...this.applied, page: this.pageIndex, size: USER_PAGE_SIZE })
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

  /** The role picker in a row changed: ask first, and put the picker back if the change is not made. */
  protected async changeRole(user: AdminUser, event: Event): Promise<void> {
    const picker = event.target as HTMLSelectElement;
    const role = picker.value as UserRole;
    if (role === user.role || this.busy().has(user.id)) {
      picker.value = user.role;
      return;
    }
    const confirmed = await this.confirm().ask({
      title: `Change the role of ${user.fullName}?`,
      message: `${user.email} changes from ${user.role} to ${role}. Their open sessions are signed out so the new role applies at once.`,
      confirmLabel: 'Change role',
      danger: role === 'ADMIN',
    });
    if (!confirmed) {
      picker.value = user.role;
      return;
    }
    this.setBusy(user.id, true);
    this.api.changeRole(user.id, role).subscribe({
      next: (updated) => {
        this.setBusy(user.id, false);
        this.replaceRow(updated);
        this.toasts.success(`${updated.fullName} is now ${updated.role}.`);
      },
      error: (error: unknown) => {
        this.setBusy(user.id, false);
        picker.value = user.role;
        this.toasts.error(toAppError(error).message);
      },
    });
  }

  protected unlock(user: AdminUser): void {
    if (this.busy().has(user.id)) {
      return;
    }
    this.setBusy(user.id, true);
    this.api.unlock(user.id).subscribe({
      next: () => {
        this.setBusy(user.id, false);
        this.toasts.success(`${user.fullName} can sign in again.`);
      },
      error: (error: unknown) => {
        this.setBusy(user.id, false);
        this.toasts.error(toAppError(error).message);
      },
    });
  }

  private replaceRow(updated: AdminUser): void {
    this.result.update((page) =>
      page
        ? {
            ...page,
            content: page.content.map((row) => (row.id === updated.id ? updated : row)),
          }
        : page,
    );
  }

  private setBusy(id: string, busy: boolean): void {
    this.busy.update((current) => {
      const next = new Set(current);
      if (busy) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }
}
