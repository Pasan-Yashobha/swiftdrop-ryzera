import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { postLoginUrl } from '../../core/auth/return-url';
import { AuthService } from '../../core/auth/auth.service';
import { APP_CONFIG } from '../../core/config/app-config';
import { AppError, toAppError } from '../../core/http/app-error';
import { AuthUser } from '../../core/models/auth.model';

const INVALID_CREDENTIALS = new AppError(
  401,
  'INVALID_CREDENTIALS',
  'The email or password is incorrect. Check both and try again.',
);

/** Console sign-in (Identity), plus the development-only token sign-in when enabled. */
@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login.page.html',
  styleUrl: './auth-layout.css',
})
export class LoginPage {
  /** Query parameters, bound by the router (withComponentInputBinding). */
  readonly returnUrl = input<string>();
  readonly reason = input<string>();

  protected readonly devLoginEnabled = inject(APP_CONFIG).devLogin;

  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly devForm = new FormGroup({
    subject: new FormControl('admin-1', { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly busy = signal(false);
  protected readonly showPassword = signal(false);
  protected readonly formError = signal<AppError | null>(null);
  /** Bumped on blur and submit, so the OnPush template re-reads the controls' touched state. */
  private readonly touchedVersion = signal(0);

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly errorBox = viewChild<ElementRef<HTMLElement>>('errorBox');

  constructor() {
    this.form.events.subscribe(() => this.touchedVersion.update((version) => version + 1));
  }

  protected showError(name: 'email' | 'password'): boolean {
    this.touchedVersion();
    const control = this.form.controls[name];
    return control.touched && control.invalid;
  }

  protected submit(): void {
    if (this.busy()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      document.getElementById(this.form.controls.email.invalid ? 'login-email' : 'login-password')?.focus();
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.signIn(this.auth.login({ email: email.trim(), password }), true);
  }

  protected submitDev(): void {
    const subject = this.devForm.getRawValue().subject.trim();
    if (!subject) {
      this.devForm.markAllAsTouched();
      return;
    }
    this.signIn(this.auth.devLogin(subject), false);
  }

  private signIn(request: Observable<AuthUser>, credentials: boolean): void {
    this.busy.set(true);
    this.formError.set(null);
    request.subscribe({
      next: (user) => {
        this.busy.set(false);
        void this.router.navigateByUrl(postLoginUrl(user.role, this.returnUrl()));
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const appError = toAppError(error);
        this.formError.set(credentials && appError.status === 401 ? INVALID_CREDENTIALS : appError);
        // Move focus to the message so screen reader and keyboard users hear it straight away.
        setTimeout(() => this.errorBox()?.nativeElement.focus());
      },
    });
  }
}
