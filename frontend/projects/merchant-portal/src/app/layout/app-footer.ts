import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';
import { MerchantStore } from '../core/merchant/merchant.store';
import { BrandMark } from './brand-mark';
import { navLinksFor } from './nav-links';

/** The dark footer with the person's own links, the contact details and the big faded word mark. */
@Component({
  selector: 'app-footer',
  imports: [RouterLink, BrandMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <footer class="site-footer">
      <div class="container">
        <div class="site-footer__grid">
          <div class="site-footer__about">
            <a class="sidebar-brand footer__brand" routerLink="/track" aria-label="SwiftDrop parcel tracking">
              <app-brand-mark />
            </a>
            <p>
              Parcel delivery across Sri Lanka for people and online shops, with the price up front and
              every step on the record.
            </p>
          </div>
          <nav aria-label="Footer">
            <h2>{{ auth.isAuthenticated() ? 'Your account' : 'Get started' }}</h2>
            <ul>
              @for (link of links(); track link.path) {
                <li><a [routerLink]="link.path">{{ link.label }}</a></li>
              }
              @if (!auth.isAuthenticated()) {
                <li><a routerLink="/signup">Create account</a></li>
              }
            </ul>
          </nav>
          <div>
            <h2>Parcels</h2>
            <ul>
              <li><a routerLink="/track">Track a parcel</a></li>
              <li>Colombo, Kandy, Galle and Jaffna</li>
            </ul>
          </div>
          <div>
            <h2>Contact</h2>
            <ul>
              <li><a href="mailto:hello@swiftdrop.lk">hello&#64;swiftdrop.lk</a></li>
              <li>Every day, 8 am to 8 pm</li>
            </ul>
          </div>
        </div>
        <div class="site-footer__legal">
          <span>&copy; {{ year }} SwiftDrop</span>
          <span>Colombo, Sri Lanka</span>
        </div>
      </div>
      <p class="site-footer__mark" aria-hidden="true">SWIFTDROP</p>
    </footer>
  `,
  styles: `
    :host {
      display: block;
    }
    .footer__brand {
      display: inline-flex;
      align-items: center;
      min-height: 2.75rem;
      padding: 0;
    }
    .site-footer li {
      color: var(--sd-on-dark-muted);
    }
  `,
})
export class AppFooter {
  protected readonly auth = inject(AuthService);
  private readonly store = inject(MerchantStore);

  protected readonly year = new Date().getFullYear();
  protected readonly links = computed(() =>
    navLinksFor(this.auth.isAuthenticated() ? this.auth.role() : null, this.store.status()),
  );
}
