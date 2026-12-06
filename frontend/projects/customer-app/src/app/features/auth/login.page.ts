import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { sanitizeReturnUrl } from '../../core/guards/auth.guard';
import { friendlyError } from '../../core/util/format';
import { GoogleSignIn, googleErrorMessage } from './google-sign-in';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-login-page',
  imports: [RouterLink, GoogleSignIn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-layout.css',
  template: `
    <div class="auth">
      <div class="auth__form">
        <div class="auth__inner">
          <header class="auth__head">
            <h1>Sign in</h1>
            <p>See your deliveries, book a rider and download receipts.</p>
          </header>

          @if (sessionExpired()) {
            <div class="alert alert--warning" role="status">
              <div><strong>You were signed out</strong>Your session ended. Sign in again to carry on where you were.</div>
            </div>
          }

          @if (errorMessage(); as err) {
            <div #errorAlert class="alert alert--danger" role="alert" tabindex="-1">
              <div><strong>We could not sign you in</strong>{{ err }}</div>
            </div>
          }

          <form class="auth__fields" novalidate (submit)="onSubmit($event)">
            <div class="field">
              <label class="field__label" for="login-email">Email</label>
              <input
                id="login-email"
                class="input"
                type="email"
                name="email"
                placeholder="e.g. nimali@example.com"
                autocomplete="email"
                inputmode="email"
                autocapitalize="off"
                spellcheck="false"
                required
                aria-describedby="login-email-err"
                [attr.aria-invalid]="showEmailError() ? true : null"
                [value]="email()"
                (input)="email.set($any($event.target).value.trim())"
                (blur)="emailTouched.set(true)"
              />
              @if (showEmailError()) {
                <p class="field__error" id="login-email-err">Enter the email you signed up with, like nimali&#64;example.com.</p>
              }
            </div>

            <div class="field">
              <label class="field__label" for="login-password">Password</label>
              <div class="password">
                <input
                  id="login-password"
                  class="input"
                  name="password"
                  placeholder="Your password"
                  autocomplete="current-password"
                  required
                  aria-describedby="login-password-err"
                  [attr.type]="showPassword() ? 'text' : 'password'"
                  [attr.aria-invalid]="showPasswordError() ? true : null"
                  [value]="password()"
                  (input)="password.set($any($event.target).value)"
                  (blur)="passwordTouched.set(true)"
                />
                <button
                  type="button"
                  class="password__toggle"
                  aria-controls="login-password"
                  [attr.aria-pressed]="showPassword()"
                  (click)="showPassword.set(!showPassword())"
                >
                  <svg class="icon" aria-hidden="true">
                    @if (showPassword()) {
                      <use href="img/icons.svg#eye-off" />
                    } @else {
                      <use href="img/icons.svg#eye" />
                    }
                  </svg>
                  <span class="visually-hidden">Show password</span>
                </button>
              </div>
              @if (showPasswordError()) {
                <p class="field__error" id="login-password-err">Enter your password. It has at least 8 characters.</p>
              }
            </div>

            <button
              type="submit"
              class="btn btn-primary btn-lg btn-block"
              [attr.aria-busy]="loading() ? true : null"
              [disabled]="loading()"
            >
              {{ loading() ? 'Signing in' : 'Sign in' }}
            </button>
          </form>

          <app-google-sign-in />

          <p class="auth__switch">
            New to SwiftDrop?
            <a routerLink="/signup" [queryParams]="switchParams()">Create an account</a>
          </p>
        </div>
      </div>

      <div class="auth__media">
        <img class="cover" src="img/photos/auth-portrait.webp" alt="" width="1100" height="1467" fetchpriority="high" />
        <p class="auth__caption">Parcels between Colombo, Kandy, Galle and Jaffna, with every step on your screen.</p>
      </div>
    </div>
  `,
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly errorAlert = viewChild<ElementRef<HTMLElement>>('errorAlert');

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly sessionExpired = signal(false);
  protected readonly showPassword = signal(false);

  protected readonly emailTouched = signal(false);
  protected readonly passwordTouched = signal(false);
  protected readonly submitted = signal(false);

  private readonly returnUrl = signal('/dashboard');

  protected readonly emailValid = computed(() => EMAIL_PATTERN.test(this.email()));
  protected readonly showEmailError = computed(
    () => (this.emailTouched() || this.submitted()) && !this.emailValid(),
  );
  protected readonly showPasswordError = computed(
    () => (this.passwordTouched() || this.submitted()) && this.password().length === 0,
  );

  /** Keeps the return address when switching to the sign-up form. */
  protected readonly switchParams = computed(() =>
    this.returnUrl() !== '/dashboard' ? { returnUrl: this.returnUrl() } : {},
  );

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.returnUrl.set(sanitizeReturnUrl(params.get('returnUrl')));
      if (params.get('reason') === 'expired') {
        this.sessionExpired.set(true);
      }
      const googleError = googleErrorMessage(params.get('error'));
      if (googleError) {
        this.showError(googleError);
      }
      if (params.has('error')) {
        // shown once: a reload or a shared link must not repeat it
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { error: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    });
  }

  protected canSubmit(): boolean {
    return this.emailValid() && this.password().length > 0;
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.loading()) {
      return;
    }
    this.submitted.set(true);
    if (!this.canSubmit()) {
      document.getElementById(this.emailValid() ? 'login-password' : 'login-email')?.focus();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);
    this.sessionExpired.set(false);

    this.auth
      .login({
        email: this.email(),
        password: this.password(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.loading.set(false);
          void this.router.navigateByUrl(this.returnUrl());
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.showError(this.messageFor(err));
        },
      });
  }

  private messageFor(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 401) {
        return 'The email or password you entered is incorrect.';
      }
      if (err.status === 429) {
        return friendlyError(err, 'Too many attempts. Wait a few minutes, then try again.');
      }
      if (err.status === 0 || err.status >= 500) {
        return 'We could not reach SwiftDrop. Check your connection and try again.';
      }
      return friendlyError(err, 'Check your email and password and try again.');
    }
    return 'We could not reach SwiftDrop. Check your connection and try again.';
  }

  /** Shows the message at the top of the form and moves focus to it. */
  private showError(message: string): void {
    this.errorMessage.set(message);
    setTimeout(() => this.errorAlert()?.nativeElement.focus());
  }
}
