import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { API_BASE_URL } from '../config/app-config';

interface ProvidersResponse {
  google?: boolean;
}

/**
 * Which other ways to sign in the server offers. Asked once per page load; until the answer arrives, and when the
 * call fails, nothing extra is offered.
 */
@Injectable({ providedIn: 'root' })
export class AuthProvidersService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly _google = signal(false);
  private requested = false;

  /** True once the server said Google sign-in is set up. */
  readonly google = this._google.asReadonly();

  load(): void {
    if (this.requested) {
      return;
    }
    this.requested = true;
    this.http.get<ProvidersResponse>(`${this.baseUrl}/auth/providers`).subscribe({
      next: (providers) => this._google.set(providers?.google === true),
      error: () => {
        this._google.set(false);
        this.requested = false;
      },
    });
  }

  /**
   * Full-page address that starts Google sign-in and comes back to this app. The sign-up page names the customer
   * role; a new account gets it either way, and an existing account always keeps its own.
   */
  googleSignInUrl(signup = false): string {
    const role = signup ? '&role=CUSTOMER' : '';
    return `${this.baseUrl}/auth/google?app=customer${role}`;
  }
}
