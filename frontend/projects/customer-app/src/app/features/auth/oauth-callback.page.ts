import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';

/**
 * Where the server sends the browser after a successful Google sign-in. The server has set the refresh cookie; the
 * app's start-up session restore normally turns it into a session before this page opens. Then it moves on to the
 * overview, or back to the sign-in page with a message when there is no session.
 */
@Component({
  selector: 'app-oauth-callback-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
    }

    .callback {
      display: grid;
      place-items: center;
      min-height: 60svh;
      padding: var(--space-8) var(--gutter);
    }

    .callback__status {
      display: inline-flex;
      align-items: center;
      gap: var(--space-3);
      color: var(--color-text-muted);
    }

    .callback__status h1 {
      margin: 0;
      font-size: var(--text-lg);
      font-weight: 500;
      letter-spacing: normal;
    }

    .spinner {
      color: var(--sd-red);
    }
  `,
  template: `
    <section class="callback">
      <div class="callback__status" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <h1>Signing you in</h1>
      </div>
    </section>
  `,
})
export class OAuthCallbackPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.session()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((signedIn) => {
        if (signedIn) {
          void this.router.navigateByUrl('/dashboard', { replaceUrl: true });
        } else {
          void this.router.navigate(['/login'], {
            queryParams: { error: 'google_failed' },
            replaceUrl: true,
          });
        }
      });
  }

  private session(): Observable<boolean> {
    if (this.auth.isAuthenticated()) {
      return of(true);
    }
    // Start-up restore already tried the cookie and got no session: asking again would only fail again.
    if (this.auth.initialized()) {
      return of(false);
    }
    return this.auth.hydrateFromCookie();
  }
}
