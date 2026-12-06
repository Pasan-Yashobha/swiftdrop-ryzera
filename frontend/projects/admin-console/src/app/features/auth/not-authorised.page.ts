import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { roleLabel } from '../../shared/util/labels';

/** Shown to signed-in people whose role may not use the console (and reachable directly). */
@Component({
  selector: 'app-not-authorised-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-layout.css',
  template: `
    <div class="auth">
      <main class="auth__panel">
        <a class="auth__brand" routerLink="/login" aria-label="SwiftDrop admin">
          <svg class="brand-mark" aria-hidden="true" viewBox="0 0 32 32">
            <path d="M17 4 28 10v12L17 28 6 22V10z" fill="currentColor" />
            <path class="brand-mark__fold" d="M6 10l11 6 11-6M17 16v12" stroke-width="1.6" fill="none" stroke-linejoin="round" />
            <path d="M1 12.5h3.5M2.5 16.5H5M0.5 20.5H4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
          <span class="brand-word">Swift<span>Drop</span></span>
          <span class="auth__brand-tag">Admin</span>
        </a>

        <div class="auth__inner">
          <header class="auth__head">
            <h1>Not authorised</h1>
            <p>The console is for SwiftDrop administrators and dispatchers.</p>
          </header>

          <div class="alert alert--warning" role="alert">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#lock" /></svg>
            @if (auth.user(); as user) {
              <div>
                <strong>The console is not open to your account</strong>
                You are signed in as {{ user.fullName }}, with a {{ role() }} account. Sign in with an administrator
                or dispatcher account instead.
              </div>
            } @else {
              <div>
                <strong>Sign in first</strong>
                You need an administrator or dispatcher account to use the console.
              </div>
            }
          </div>

          <div class="cluster">
            @if (auth.user()) {
              <button type="button" class="btn btn-primary" (click)="auth.logout()">
                Sign in with another account
              </button>
            } @else {
              <a class="btn btn-primary" routerLink="/login">Go to sign in</a>
            }
          </div>

          <p class="auth__foot">
            Looking for your deliveries or your shop? Those live in the SwiftDrop app and the merchant portal, not here.
          </p>
        </div>
      </main>

      <div class="auth__media">
        <img class="cover" src="img/photos/dispatch-team.webp" alt="" width="1600" height="1066" fetchpriority="high" />
        <p class="auth__caption">The people who keep parcels moving across Sri Lanka.</p>
      </div>
    </div>
  `,
})
export class NotAuthorisedPage {
  protected readonly auth = inject(AuthService);
  protected readonly role = computed(() => roleLabel(this.auth.role()).toLowerCase());
}
