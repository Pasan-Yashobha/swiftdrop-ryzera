import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { AppError, toAppError } from '../../core/http/app-error';
import { focusFirstInvalid } from '../../shared/forms/focus-first-invalid';
import { applyServerErrors } from '../../shared/forms/server-errors';
import {
  notBlank,
  PASSWORD_RULES,
  passwordPolicy,
  phoneNumber,
  sameAsSibling,
} from '../../shared/forms/validators';
import { normalizePhone } from '../../shared/util/phone';
import { FieldControl, FormField } from '../../shared/ui/form-field/form-field';
import { PasswordField } from '../../shared/ui/password-field/password-field';
import { focusAfterRender } from '../../shared/util/focus';
import { AuthShell } from './auth-shell';
import { GoogleSignIn } from './google-sign-in';

const EMAIL_TAKEN = new AppError(
  409,
  'EMAIL_TAKEN',
  'An account with this email already exists. Sign in instead, or reset your password if you forgot it.',
);

@Component({
  selector: 'app-signup-page',
  imports: [ReactiveFormsModule, RouterLink, AuthShell, FormField, FieldControl, PasswordField, GoogleSignIn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  templateUrl: './signup.page.html',
  styleUrl: './auth.css',
})
export class SignupPage {
  /** The kinds of account a person can open here, explained in plain words. */
  protected readonly availableRoles = [
    {
      value: 'MERCHANT' as const,
      label: 'A business',
      description:
        'Ship your shop orders, upload them in bulk or connect by API. We review each business before its first order.',
    },
    {
      value: 'CUSTOMER' as const,
      label: 'Just me',
      description: 'Check prices, follow your parcels and keep your delivery receipts.',
    },
    {
      value: 'COURIER' as const,
      label: 'A courier',
      description: 'Ride for SwiftDrop and see the parcels assigned to you on your route board.',
    },
  ];

  protected readonly form = new FormGroup({
    fullName: new FormControl('', {
      nonNullable: true,
      validators: [notBlank, Validators.maxLength(100)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [notBlank, Validators.email, Validators.maxLength(254)],
    }),
    phone: new FormControl('', { nonNullable: true, validators: [notBlank, phoneNumber] }),
    role: new FormControl<'MERCHANT' | 'CUSTOMER' | 'COURIER'>('MERCHANT', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, passwordPolicy],
    }),
    confirmPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, sameAsSibling('password')],
    }),
    agreeTerms: new FormControl(true, { nonNullable: true }),
  });

  protected readonly busy = signal(false);
  protected readonly error = signal<AppError | null>(null);

  private readonly password = toSignal(this.form.controls.password.valueChanges, {
    initialValue: '',
  });
  /** The account type picked above; the Google link asks for the same one. */
  protected readonly selectedRole = toSignal(this.form.controls.role.valueChanges, {
    initialValue: this.form.controls.role.value,
  });

  /** The password rules with whether the current input satisfies each, shown as a live checklist. */
  protected readonly rules = computed(() =>
    PASSWORD_RULES.map((rule) => ({ label: rule.label, met: rule.test(this.password()) })),
  );
  protected readonly confirmMessages = { mismatch: 'The passwords do not match.' };

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    this.form.controls.password.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.form.controls.confirmPassword.updateValueAndValidity());
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.host.nativeElement);
      return;
    }
    const value = this.form.getRawValue();
    this.busy.set(true);
    this.error.set(null);
    this.auth
      .signup({
        fullName: value.fullName.trim(),
        email: value.email.trim(),
        phone: normalizePhone(value.phone),
        password: value.password,
        role: value.role,
      })
      .subscribe({
        next: (user) => {
          if (user.role === 'MERCHANT') {
            void this.router.navigateByUrl('/onboarding');
          } else {
            void this.router.navigateByUrl('/welcome');
          }
        },
        error: (error: unknown) => this.onFailure(toAppError(error)),
      });
  }

  private onFailure(error: AppError): void {
    this.busy.set(false);
    applyServerErrors(this.form, error);
    this.error.set(error.status === 409 ? EMAIL_TAKEN : error);
    focusAfterRender(this.injector, () =>
      this.host.nativeElement.querySelector<HTMLElement>('#signup-error') ?? undefined,
    );
  }
}
