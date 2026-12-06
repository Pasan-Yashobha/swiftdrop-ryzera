import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { MerchantStore } from '../../core/merchant/merchant.store';
import { homePathFor } from '../../layout/nav-links';
import { Icon } from '../../shared/ui/icon/icon';

/** Shown for any address the portal does not know. Offers the person's own home page and parcel tracking. */
@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page not-found">
      <p class="not-found__code" aria-hidden="true">404</p>
      <p class="eyebrow">Page not found</p>
      <h1>We could not find that page.</h1>
      <p class="not-found__lead">
        The link may be old, or the address may have a typing mistake. Nothing has been lost from your account.
      </p>
      <div class="cluster">
        <a class="btn btn-primary btn--arrow" [routerLink]="homePath()">{{ homeText() }}</a>
        <a class="btn btn-secondary" routerLink="/track">
          <app-icon name="package-search" />
          Track a parcel
        </a>
      </div>
      <p class="muted small">
        Still stuck? Write to <a href="mailto:hello@swiftdrop.lk">hello&#64;swiftdrop.lk</a>.
      </p>
    </div>
  `,
  styles: `
    .not-found {
      display: grid;
      justify-items: start;
      gap: var(--space-4);
      max-width: 44rem;
      padding-block: var(--space-8) var(--space-9);
    }
    .not-found h1,
    .not-found p {
      margin: 0;
    }
    .not-found__code {
      color: var(--sd-line-strong);
      font-size: clamp(5rem, 22vw, 10rem);
      font-weight: 500;
      letter-spacing: var(--tracking-display);
      line-height: 0.9;
    }
    .not-found__lead {
      max-width: 36rem;
      color: var(--color-text-muted);
      font-size: var(--text-lg);
    }
  `,
})
export class NotFoundPage {
  private readonly auth = inject(AuthService);
  private readonly store = inject(MerchantStore);

  protected readonly homePath = computed(() => homePathFor(this.auth.role(), this.store.status()));
  protected readonly homeText = computed(() => (this.auth.role() ? 'Go to your home page' : 'Go to sign in'));
}
