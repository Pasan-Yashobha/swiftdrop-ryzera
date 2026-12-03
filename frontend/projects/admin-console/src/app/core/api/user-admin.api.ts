import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/app-config';
import { UserRole } from '../models/auth.model';
import { PageResponse } from '../models/page.model';
import { AdminUser, UserQuery } from '../models/user.model';
import { toHttpParams } from './query-params';

/** Admin endpoints of the Identity service: list accounts, change a role, clear a lockout. */
@Injectable({ providedIn: 'root' })
export class UserAdminApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(API_BASE_URL)}/admin/users`;

  list(query: UserQuery): Observable<PageResponse<AdminUser>> {
    return this.http.get<PageResponse<AdminUser>>(this.base, { params: toHttpParams(query) });
  }

  /** The user's open sessions are revoked, so the new role applies from their next sign-in. */
  changeRole(id: string, role: UserRole): Observable<AdminUser> {
    return this.http.put<AdminUser>(`${this.base}/${encodeURIComponent(id)}/role`, { role });
  }

  /** Clears the sign-in lockout after too many wrong passwords. */
  unlock(id: string): Observable<void> {
    return this.http.put<void>(`${this.base}/${encodeURIComponent(id)}/unlock`, null);
  }
}
