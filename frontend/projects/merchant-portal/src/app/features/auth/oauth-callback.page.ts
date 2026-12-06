import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';

/**
 * Where Identity sends the browser after a successful Google sign-in. Identity has set the refresh cookie; the
 * portal's start-up session restore normally turns it into a session before this page opens (otherwise the page asks
 * once more). A merchant goes to the dashboard, whose guards send a business that is not registered yet to onboarding
 * and one awaiting approval to the status page; every other role goes to its home page. Without a session the person
 * goes back to the sign-in page with a message.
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
      min-height: 50svh;
      padding-block: var(--space-8);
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
    this.auth
      .hydrateFromCookie()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((signedIn) => {
        if (!signedIn) {
          void this.router.navigate(['/login'], {
            queryParams: { error: 'google_failed' },
            replaceUrl: true,
          });
          return;
        }
        const home = this.auth.isMerchant() ? '/dashboard' : '/welcome';
        void this.router.navigateByUrl(home, { replaceUrl: true });
      });
  }
}
