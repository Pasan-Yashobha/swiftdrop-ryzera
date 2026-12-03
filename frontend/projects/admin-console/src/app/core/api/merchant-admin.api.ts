import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/app-config';
import { AdminMerchant, MerchantQuery } from '../models/merchant.model';
import { PageResponse } from '../models/page.model';
import { toHttpParams } from './query-params';

/** Admin endpoints of the Merchant service: review, approve, reject, suspend and reinstate merchants. */
@Injectable({ providedIn: 'root' })
export class MerchantAdminApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(API_BASE_URL)}/admin/merchants`;

  list(query: MerchantQuery): Observable<PageResponse<AdminMerchant>> {
    return this.http.get<PageResponse<AdminMerchant>>(this.base, { params: toHttpParams(query) });
  }

  /** PENDING, REJECTED or SUSPENDED becomes APPROVED. */
  approve(id: string): Observable<AdminMerchant> {
    return this.http.post<AdminMerchant>(`${this.base}/${encodeURIComponent(id)}/approve`, null);
  }

  /** Only a PENDING merchant can be rejected; the reason is required. */
  reject(id: string, reason: string): Observable<AdminMerchant> {
    return this.http.post<AdminMerchant>(`${this.base}/${encodeURIComponent(id)}/reject`, {
      reason,
    });
  }

  /** Only an APPROVED merchant can be suspended; the reason is required. */
  suspend(id: string, reason: string): Observable<AdminMerchant> {
    return this.http.post<AdminMerchant>(`${this.base}/${encodeURIComponent(id)}/suspend`, {
      reason,
    });
  }

  /** SUSPENDED becomes APPROVED again. */
  reinstate(id: string): Observable<AdminMerchant> {
    return this.http.post<AdminMerchant>(`${this.base}/${encodeURIComponent(id)}/reinstate`, null);
  }
}
