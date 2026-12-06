import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { sanitizeReturnUrl } from '../../core/guards/auth.guard';
import { friendlyError } from '../../core/util/format';
import { GoogleSignIn } from './google-sign-in';

/** Same rules as the Identity service's sign-up validator. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 100;
export const NAME_MIN = 2;

function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[\s-]/g, '');
  if (!cleaned) return null;
  // Local Sri Lankan format (e.g. 0719319477 -> +94719319477)
  if (/^0\d{9}$/.test(cleaned)) {
    return '+94' + cleaned.substring(1);
  }
  // Missing '+' prefix for international format (e.g. 94719319477 -> +94719319477)
  if (/^94\d{9}$/.test(cleaned)) {
    return '+' + cleaned;
  }
  return cleaned;
}

type SignupField = 'name' | 'email' | 'phone' | 'password' | 'confirm';

@Component({
  selector: 'app-signup-page',
  imports: [RouterLink, GoogleSignIn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-layout.css',
  template: `
    <div class="auth">
      <div class="auth__form">
        <div class="auth__inner">
          <header class="auth__head">
            <h1>Create an account</h1>
            <p>Book riders, see prices before you pay and keep every delivery in one list.</p>
          </header>

          @if (errorMessage(); as err) {
            <div #errorAlert class="alert alert--danger" role="alert" tabindex="-1">
              <div><strong>We could not create your account</strong>{{ err }}</div>
            </div>
          }

          <form class="auth__fields" novalidate (submit)="onSubmit($event)">
            <p class="muted small">Fields marked <span class="field__req" aria-hidden="true">*</span><span class="visually-hidden">with a star</span> are required.</p>

            <div class="field">
              <label class="field__label" for="signup-name">Full name <span class="field__req" aria-hidden="true">*</span></label>
              <input
                id="signup-name"
                class="input"
                type="text"
                name="name"
                placeholder="e.g. Nimali Perera"
                autocomplete="name"
                required
                aria-describedby="signup-name-err"
                [attr.aria-invalid]="show('name', !isNameValid()) ? true : null"
                [value]="fullName()"
                (input)="fullName.set($any($event.target).value)"
                (blur)="touch('name')"
              />
              @if (show('name', !isNameValid())) {
                <p class="field__error" id="signup-name-err">Enter your name, at least 2 characters.</p>
              }
            </div>

            <div class="field">
              <label class="field__label" for="signup-email">Email <span class="field__req" aria-hidden="true">*</span></label>
              <input
                id="signup-email"
                class="input"
                type="email"
                name="email"
                placeholder="e.g. nimali@example.com"
                autocomplete="email"
                inputmode="email"
                autocapitalize="off"
                spellcheck="false"
                required
                aria-describedby="signup-email-hint signup-email-err"
                [attr.aria-invalid]="show('email', !isEmailValid()) ? true : null"
                [value]="email()"
                (input)="email.set($any($event.target).value.trim())"
                (blur)="touch('email')"
              />
              @if (show('email', !isEmailValid())) {
                <p class="field__error" id="signup-email-err">Enter an email address like nimali&#64;example.com.</p>
              } @else {
                <p class="field__hint" id="signup-email-hint">You sign in with it, and booking updates and receipts go there.</p>
              }
            </div>

            <div class="field">
              <label class="field__label" for="signup-phone">Mobile number <span class="field__opt">(optional)</span></label>
              <input
                id="signup-phone"
                class="input"
                type="tel"
                name="phone"
                placeholder="e.g. 077 123 4567"
                autocomplete="tel"
                inputmode="tel"
                aria-describedby="signup-phone-hint signup-phone-err"
                [attr.aria-invalid]="show('phone', !isPhoneValid()) ? true : null"
                [value]="phone()"
                (input)="phone.set($any($event.target).value.trim())"
                (blur)="touch('phone')"
              />
              @if (show('phone', !isPhoneValid())) {
                <p class="field__error" id="signup-phone-err">Enter a mobile number like 077 123 4567 or +94 77 123 4567.</p>
              } @else {
                <p class="field__hint" id="signup-phone-hint">For text messages about your deliveries.</p>
              }
            </div>

            <div class="field">
              <label class="field__label" for="signup-password">Password <span class="field__req" aria-hidden="true">*</span></label>
              <div class="password">
                <input
                  id="signup-password"
                  class="input"
                  name="new-password"
                  placeholder="At least 8 characters"
                  autocomplete="new-password"
                  required
                  aria-describedby="signup-password-hint signup-password-err"
                  [attr.type]="showPassword() ? 'text' : 'password'"
                  [attr.aria-invalid]="show('password', !isPasswordValid()) ? true : null"
                  [value]="password()"
                  (input)="password.set($any($event.target).value)"
                  (blur)="touch('password')"
                />
                <button
                  type="button"
                  class="password__toggle"
                  aria-controls="signup-password signup-confirm"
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
                  <span class="visually-hidden">Show passwords</span>
                </button>
              </div>
              @if (show('password', !isPasswordValid())) {
                <p class="field__error" id="signup-password-err">Use 8 to 100 characters.</p>
              } @else {
                <p class="field__hint" id="signup-password-hint">8 to 100 characters. A short sentence is easy to remember.</p>
              }
            </div>

            <div class="field">
              <label class="field__label" for="signup-confirm">Repeat password <span class="field__req" aria-hidden="true">*</span></label>
              <input
                id="signup-confirm"
                class="input"
                name="confirm-password"
                placeholder="Type it once more"
                autocomplete="new-password"
                required
                aria-describedby="signup-confirm-err"
                [attr.type]="showPassword() ? 'text' : 'password'"
                [attr.aria-invalid]="show('confirm', !passwordsMatch() || !confirmPassword()) ? true : null"
                [value]="confirmPassword()"
                (input)="confirmPassword.set($any($event.target).value)"
                (blur)="touch('confirm')"
              />
              @if (show('confirm', !passwordsMatch() || !confirmPassword())) {
                <p class="field__error" id="signup-confirm-err">The two passwords do not match. Type the same password twice.</p>
              }
            </div>

            <button
              type="submit"
              class="btn btn-primary btn-lg btn-block"
              [attr.aria-busy]="loading() ? true : null"
              [disabled]="loading()"
            >
              {{ loading() ? 'Creating your account' : 'Create account' }}
            </button>
          </form>

          <app-google-sign-in [signup]="true" />

          <p class="auth__switch">
            Already have an account?
            <a routerLink="/login" [queryParams]="switchParams()">Sign in</a>
          </p>
        </div>
      </div>

      <div class="auth__media">
        <img class="cover" src="img/photos/auth-portrait.webp" alt="" width="1100" height="1467" fetchpriority="high" />
        <p class="auth__caption">See the price before you book, then follow the parcel to the door.</p>
      </div>
    </div>
  `,
})
export class SignupPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly errorAlert = viewChild<ElementRef<HTMLElement>>('errorAlert');

  protected readonly fullName = signal('');
  protected readonly email = signal('');
  protected readonly phone = signal('');
  protected readonly password = signal('');
  protected readonly confirmPassword = signal('');
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly showPassword = signal(false);

  protected readonly touched = signal<Partial<Record<SignupField, boolean>>>({});
  protected readonly submitted = signal(false);

  private readonly returnUrl = sanitizeReturnUrl(this.route.snapshot?.queryParamMap?.get('returnUrl'));

  protected readonly switchParams = computed(() =>
    this.returnUrl !== '/dashboard' ? { returnUrl: this.returnUrl } : {},
  );

  protected readonly isNameValid = computed(() => this.fullName().trim().length >= NAME_MIN);

  protected readonly isEmailValid = computed(() => {
    const e = this.email();
    return e.length > 3 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  });

  protected readonly isPhoneValid = computed(() => {
    const p = this.phone().trim();
    if (!p) return true; // Optional field
    const normalized = normalizePhone(p);
    return !!normalized && /^\+[1-9]\d{6,14}$/.test(normalized);
  });

  protected readonly isPasswordValid = computed(() => {
    const length = this.password().length;
    return length >= PASSWORD_MIN && length <= PASSWORD_MAX;
  });

  protected readonly passwordsMatch = computed(() => {
    return this.password() === this.confirmPassword();
  });

  protected readonly canSubmit = computed(() => {
    return (
      this.isNameValid() &&
      this.isEmailValid() &&
      this.isPhoneValid() &&
      this.isPasswordValid() &&
      this.passwordsMatch()
    );
  });

  /** An error shows once the field was left or the form was sent. */
  protected show(field: SignupField, invalid: boolean): boolean {
    return invalid && (this.submitted() || !!this.touched()[field]);
  }

  protected touch(field: SignupField): void {
    this.touched.update((t) => ({ ...t, [field]: true }));
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.loading()) {
      return;
    }
    this.submitted.set(true);
    if (!this.canSubmit()) {
      this.focusFirstInvalid();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    const normalizedPhone = normalizePhone(this.phone());

    this.auth
      .signup({
        fullName: this.fullName().trim(),
        email: this.email().trim().toLowerCase(),
        phone: normalizedPhone,
        password: this.password(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.loading.set(false);
          void this.router.navigateByUrl(this.returnUrl);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.showError(this.messageFor(err));
        },
      });
  }

  private messageFor(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 409) {
        return 'An account with this email already exists. Sign in instead, or use another email.';
      }
      if (err.error?.details && Array.isArray(err.error.details) && err.error.details.length > 0) {
        const detailMessages = err.error.details
          .map((d: { message?: string }) => d.message)
          .filter((m: unknown): m is string => typeof m === 'string' && m.length > 0)
          .join('. ');
        if (detailMessages) {
          return detailMessages;
        }
      }
      if (err.status === 0 || err.status >= 500) {
        return 'We could not reach SwiftDrop. Check your connection and try again.';
      }
      return friendlyError(err, 'Check the details above and try again.');
    }
    return 'We could not reach SwiftDrop. Check your connection and try again.';
  }

  private focusFirstInvalid(): void {
    const order: [boolean, string][] = [
      [this.isNameValid(), 'signup-name'],
      [this.isEmailValid(), 'signup-email'],
      [this.isPhoneValid(), 'signup-phone'],
      [this.isPasswordValid(), 'signup-password'],
      [this.passwordsMatch() && !!this.confirmPassword(), 'signup-confirm'],
    ];
    const first = order.find(([valid]) => !valid);
    if (first) document.getElementById(first[1])?.focus();
  }

  private showError(message: string): void {
    this.errorMessage.set(message);
    setTimeout(() => this.errorAlert()?.nativeElement.focus());
  }
}
