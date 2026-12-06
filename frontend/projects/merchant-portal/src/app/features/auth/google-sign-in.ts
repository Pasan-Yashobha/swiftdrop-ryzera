import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { AuthApiService } from '../../core/auth/auth-api.service';
import { AuthProvidersService } from '../../core/auth/auth-providers.service';

/** Codes Identity puts in `/login?error=` after a Google sign-in, with what the person reads. */
export const GOOGLE_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  google_unavailable: 'Google sign-in is not set up on this server yet. Sign in with your email and password.',
  google_denied: 'You cancelled Google sign-in. Try again, or use your email and password.',
  google_failed: 'Google sign-in did not work. Try again, or use your email and password.',
  google_unverified:
    'Your Google email address is not verified. Verify it with Google, or use your email and password.',
  google_blocked: 'This account cannot sign in with Google. Use your email and password.',
};

/** The message for a `?error=` code, or null when the code is not one of ours. */
export function googleErrorMessage(code: string | null | undefined): string | null {
  return code && Object.prototype.hasOwnProperty.call(GOOGLE_ERROR_MESSAGES, code)
    ? GOOGLE_ERROR_MESSAGES[code]
    : null;
}

/**
 * "or" divider and the Google link under the sign-in and sign-up forms (styles in auth.css). A plain link: the browser
 * leaves the portal for Google and comes back through Identity. Shown only once Identity said Google is set up; it sits
 * below the form, so appearing late moves nothing the person is looking at.
 */
@Component({
  selector: 'app-google-sign-in',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: `
    @if (providers.google()) {
      <div class="auth__google">
        <p class="auth__divider">or</p>
        <a class="btn btn-secondary btn-block btn-google" [href]="href()">
          <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" focusable="false">
            <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z" />
            <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z" />
            <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z" />
            <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 6.29C4.672 4.163 6.656 3.58 9 3.58Z" />
          </svg>
          {{ label() }}
        </a>
      </div>
    }
  `,
})
export class GoogleSignIn implements OnInit {
  /** The account type picked on the sign-up page; empty on the sign-in page (an existing account keeps its own). */
  readonly role = input<'MERCHANT' | 'CUSTOMER' | 'COURIER'>();
  readonly label = input('Continue with Google');

  protected readonly providers = inject(AuthProvidersService);
  private readonly api = inject(AuthApiService);
  protected readonly href = computed(() => this.api.googleSignInUrl(this.role()));

  ngOnInit(): void {
    this.providers.load();
  }
}
