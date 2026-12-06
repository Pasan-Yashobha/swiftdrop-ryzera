import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ApiKeysSection } from '../api-keys/api-keys-section';
import { CredentialTestHelper } from '../api-keys/credential-test-helper';
import { EnvironmentBadge } from '../api-keys/environment-badge';
import { OAuthClientsSection } from '../api-keys/oauth-clients-section';
import { DeveloperNav } from '../shared/developer-nav';

/** Credentials for the merchant API: the two environments, API keys, OAuth clients and a way to check them. */
@Component({
  selector: 'app-api-keys-page',
  imports: [ApiKeysSection, OAuthClientsSection, CredentialTestHelper, DeveloperNav, EnvironmentBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dev">
      <header class="dev-head">
        <div class="dev-head__text">
          <p class="eyebrow">Developers</p>
          <h1>API keys</h1>
          <p class="dev-head__lead">
            Keys let your own systems create and track SwiftDrop orders without anyone signing in to
            the portal.
          </p>
        </div>
        <app-developer-nav />
      </header>

      <section class="envs" aria-labelledby="environments-heading">
        <h2 id="environments-heading" class="dev-title">Test and live</h2>
        <div class="envs__grid">
          <div class="envs__item" data-testid="env-test">
            <app-environment-badge environment="TEST" />
            <p>
              <strong>Test keys create orders that no rider collects.</strong> Nobody is charged and
              no webhook is sent, so you can try every call while you build. Test keys start with
              <code class="dev-code" data-technical>sd_test_</code>.
            </p>
          </div>
          <div class="envs__item" data-testid="env-live">
            <app-environment-badge environment="LIVE" />
            <p>
              <strong>Live keys create real deliveries.</strong> A rider collects every parcel you
              book, the delivery fee applies, and your webhook hears about each change. Live keys start
              with <code class="dev-code" data-technical>sd_live_</code>.
            </p>
          </div>
        </div>
      </section>

      <app-api-keys-section />
      <app-oauth-clients-section />
      <app-credential-test-helper />
    </div>
  `,
  styleUrls: ['../shared/developers.css'],
  styles: `
    .envs {
      display: grid;
      gap: var(--space-4);
      padding: var(--space-5);
      background: var(--sd-paper);
    }
    .envs .dev-title {
      font-size: var(--text-xl);
    }
    .envs__grid {
      display: grid;
      gap: var(--space-5);
      grid-template-columns: minmax(0, 1fr);
    }
    .envs__item {
      display: grid;
      align-content: start;
      justify-items: start;
      gap: var(--space-3);
    }
    .envs__item p {
      margin: 0;
      max-width: 34rem;
    }
    .envs__item strong {
      font-weight: 500;
    }
    @media (min-width: 48rem) {
      .envs {
        padding: var(--space-6);
      }
      .envs__grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-6);
      }
      .envs__item + .envs__item {
        padding-left: var(--space-6);
        border-left: 1px solid var(--sd-line-strong);
      }
    }
  `,
})
export class ApiKeysPage {}
