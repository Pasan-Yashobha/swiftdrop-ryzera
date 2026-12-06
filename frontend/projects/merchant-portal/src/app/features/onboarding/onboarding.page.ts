import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { AppError, toAppError } from '../../core/http/app-error';
import { MerchantStore } from '../../core/merchant/merchant.store';
import { MerchantProfileRequest } from '../../core/models/merchant.model';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { MerchantForm } from '../merchant-form/merchant-form';

/** Step two of getting started: register the business so an administrator can approve it. */
@Component({
  selector: 'app-onboarding-page',
  imports: [MerchantForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page onboarding">
      <header class="page-head">
        <div>
          <p class="eyebrow">Business account</p>
          <h1>Register your business</h1>
          <p class="page-head__lead">
            Tell us who you are and where riders collect your parcels. It takes about two minutes.
          </p>
        </div>
      </header>

      <ol class="progress-steps" aria-label="Getting started">
        <li class="is-done">Create your sign-in</li>
        <li class="is-current" aria-current="step">Business details</li>
        <li>Review by SwiftDrop</li>
        <li>Start shipping</li>
      </ol>

      <div class="onboarding-grid">
        <div class="card onboarding-form">
          <app-merchant-form
            submitLabel="Submit for approval"
            [defaultEmail]="auth.user()?.email ?? ''"
            [busy]="busy()"
            [submitError]="error()"
            (submitted)="register($event)"
          />
        </div>

        <aside class="onboarding-aside" aria-labelledby="next-steps">
          <h2 id="next-steps" class="onboarding-aside__title">What happens next</h2>
          <ol class="onboarding-aside__list">
            <li>A SwiftDrop administrator checks your details, usually within one working day.</li>
            <li>We email the decision to your contact email.</li>
            <li>Once approved, you can create orders, upload them in bulk and make API keys.</li>
          </ol>
          <p class="muted small">You can change these details later from your business profile.</p>
        </aside>
      </div>
    </div>
  `,
  styles: `
    .onboarding {
      max-width: 70rem;
      margin-inline: auto;
    }
    .onboarding-grid {
      display: grid;
      gap: var(--space-5);
      grid-template-columns: minmax(0, 1fr);
    }
    .onboarding-aside {
      display: grid;
      align-content: start;
      gap: var(--space-3);
      padding: var(--space-5);
      border-radius: var(--radius-lg);
      background: var(--sd-paper);
    }
    .onboarding-aside__title {
      margin: 0;
      font-size: var(--text-lg);
      font-weight: 500;
    }
    .onboarding-aside__list {
      display: grid;
      gap: var(--space-2);
      margin: 0;
      padding-left: 1.1rem;
    }
    .onboarding-aside p {
      margin: 0;
    }
    @media (min-width: 64rem) {
      .onboarding-grid {
        grid-template-columns: minmax(0, 1fr) 18rem;
        align-items: start;
      }
    }
  `,
})
export class OnboardingPage {
  protected readonly auth = inject(AuthService);
  protected readonly busy = signal(false);
  protected readonly error = signal<AppError | null>(null);

  private readonly store = inject(MerchantStore);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastService);

  protected register(request: MerchantProfileRequest): void {
    this.busy.set(true);
    this.error.set(null);
    this.store.register(request).subscribe({
      next: () => {
        this.toasts.success('Application sent. We will email you when it has been reviewed.');
        void this.router.navigateByUrl('/status');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const appError = toAppError(error);
        if (appError.code === 'MERCHANT_ALREADY_REGISTERED') {
          this.store.invalidate();
          void this.router.navigateByUrl('/status');
          return;
        }
        this.error.set(appError);
      },
    });
  }
}
