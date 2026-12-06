import { inject, Injectable, signal } from '@angular/core';
import { AuthApiService } from './auth-api.service';

/**
 * Which other ways to sign in the server offers. Asked once per page load; until the answer arrives, and when the
 * call fails, nothing extra is offered.
 */
@Injectable({ providedIn: 'root' })
export class AuthProvidersService {
  private readonly api = inject(AuthApiService);
  private readonly _google = signal(false);
  private requested = false;

  /** True once the server said Google sign-in is set up. */
  readonly google = this._google.asReadonly();

  load(): void {
    if (this.requested) {
      return;
    }
    this.requested = true;
    this.api.providers().subscribe({
      next: (providers) => this._google.set(providers?.google === true),
      error: () => {
        this._google.set(false);
        this.requested = false;
      },
    });
  }
}
