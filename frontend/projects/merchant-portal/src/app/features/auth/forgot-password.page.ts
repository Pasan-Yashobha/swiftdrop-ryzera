import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthApiService } from '../../core/auth/auth-api.service';
import { toAppError } from '../../core/http/app-error';
import { focusFirstInvalid } from '../../shared/forms/focus-first-invalid';
import { notBlank } from '../../shared/forms/validators';
import { FieldControl, FormField } from '../../shared/ui/form-field/form-field';
import { AuthShell } from './auth-shell';

@Component({
  selector: 'app-forgot-password-page',
  imports: [ReactiveFormsModule, RouterLink, AuthShell, FormField, FieldControl],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  templateUrl: './forgot-password.page.html',
  styleUrl: './auth.css',
})
export class ForgotPasswordPage {
  private readonly authApi = inject(AuthApiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [notBlank, Validators.email] }),
  });

  protected readonly busy = signal(false);
  protected readonly submitted = signal(false);
  protected readonly feedbackMessage = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.host.nativeElement);
      return;
    }

    const email = this.form.controls.email.value.trim();
    this.busy.set(true);
    this.errorMessage.set(null);

    this.authApi.forgotPassword(email).subscribe({
      next: () => {
        this.busy.set(false);
        this.submitted.set(true);
        this.feedbackMessage.set(
          `If an account with ${email} exists, we have sent it a link to choose a new password. The link works for a limited time.`,
        );
      },
      error: (err: unknown) => {
        this.busy.set(false);
        const appErr = toAppError(err);
        this.errorMessage.set(appErr.message || 'We could not send the link. Please try again.');
      },
    });
  }
}

