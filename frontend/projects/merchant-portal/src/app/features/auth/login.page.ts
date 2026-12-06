import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewEncapsulation,
  computed,
  inject,
  Injector,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { notBlank } from '../../shared/forms/validators';
import { focusFirstInvalid } from '../../shared/forms/focus-first-invalid';
import { AppError, toAppError } from '../../core/http/app-error';
import { AuthUser } from '../../core/models/auth.model';
import { safeReturnUrl } from '../../core/auth/return-url';
import { FieldControl, FormField } from '../../shared/ui/form-field/form-field';
import { PasswordField } from '../../shared/ui/password-field/password-field';
import { focusAfterRender } from '../../shared/util/focus';
import { roleLabel } from '../../shared/util/present';
import { AuthShell } from './auth-shell';
import { GoogleSignIn, googleErrorMessage } from './google-sign-in';

const INVALID_CREDENTIALS = new AppError(
  401,
  'INVALID_CREDENTIALS',
  'The email or password is incorrect. Check both and try again.',
);

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, AuthShell, FormField, FieldControl, PasswordField, GoogleSignIn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  templateUrl: './login.page.html',
  styleUrl: './auth.css',
})
export class LoginPage implements OnInit {
  /** Query parameters, bound by the router (withComponentInputBinding). */
  readonly returnUrl = input<string>();
  readonly reason = input<string>();
  /** Set by Identity after a Google sign-in that did not work, e.g. `google_denied`. */
  readonly error = input<string>();

  protected readonly auth = inject(AuthService);

  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [notBlank, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    rememberMe: new FormControl(true, { nonNullable: true }),
  });

  protected readonly busy = signal(false);
  protected readonly formError = signal<AppError | null>(null);
  protected readonly signedInRole = computed(() => roleLabel(this.auth.role()));
  /** The Google sign-in message, kept after the code is removed from the address. */
  protected readonly googleError = signal<string | null>(null);

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  ngOnInit(): void {
    const code = this.error();
    if (code === undefined) {
      return;
    }
    this.googleError.set(googleErrorMessage(code));
    // shown once: a reload or a shared link must not repeat it
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { error: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.host.nativeElement);
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.signIn(this.auth.login({ email: email.trim(), password }));
  }

  protected signOut(): void {
    this.auth.logout();
  }

  private signIn(request: Observable<AuthUser>): void {
    this.busy.set(true);
    this.formError.set(null);
    this.googleError.set(null);
    request.subscribe({
      next: (user) => this.onSignedIn(user),
      error: (error: unknown) => {
        this.busy.set(false);
        const appError = toAppError(error);
        this.formError.set(appError.status === 401 ? INVALID_CREDENTIALS : appError);
        focusAfterRender(this.injector, () =>
          this.host.nativeElement.querySelector<HTMLElement>('#login-error') ?? undefined,
        );
      },
    });
  }

  private onSignedIn(user: AuthUser): void {
    this.busy.set(false);
    if (user.role === 'MERCHANT') {
      const target = safeReturnUrl(this.returnUrl()) ?? '/dashboard';
      void this.router.navigateByUrl(target);
    } else {
      void this.router.navigateByUrl('/welcome');
    }
  }
}
