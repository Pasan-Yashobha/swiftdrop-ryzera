import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CodeBlock } from '../shared/code-block';
import {
  PING_WITH_ACCESS_TOKEN_CURL,
  PING_WITH_API_KEY_CURL,
  TOKEN_REQUEST_CURL,
  withBaseUrl,
} from '../shared/curl-samples';
import { injectPublicApiUrl } from '../shared/public-api-url';

/** Copy-paste cURL commands to check a credential. They contain placeholders only, never a real secret. */
@Component({
  selector: 'app-credential-test-helper',
  imports: [RouterLink, CodeBlock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="dev-section" aria-labelledby="test-credentials-heading">
      <div class="dev-section__text">
        <h2 id="test-credentials-heading" class="dev-title">Test your credentials</h2>
        <p class="dev-lead">
          Put your own key or client details in place of the capitals and run a command in a
          terminal. A working credential answers with your business name, its environment and what
          it may do.
        </p>
      </div>
      <div class="helper">
        <div class="helper__col">
          <h3 class="dev-subtitle">With an API key</h3>
          <app-code-block title="Check an API key" [code]="pingWithApiKey" />
        </div>
        <div class="helper__col">
          <h3 class="dev-subtitle">With an OAuth client</h3>
          <p class="dev-lead">Ask for an access token, then send it as a Bearer token.</p>
          <app-code-block title="Request an access token" [code]="tokenRequest" />
          <app-code-block title="Check the access token" [code]="pingWithAccessToken" />
        </div>
      </div>
      <p class="dev-lead">
        Never paste a real key or secret into a chat, a support ticket or a public repository. Next,
        read the <a routerLink="/developers/docs">API documentation</a> to create your first order.
      </p>
    </section>
  `,
  styleUrls: ['../shared/developers.css'],
  styles: `
    .helper {
      display: grid;
      gap: var(--space-6);
      grid-template-columns: minmax(0, 1fr);
    }
    .helper__col {
      display: grid;
      align-content: start;
      gap: var(--space-3);
      min-width: 0;
    }
    @media (min-width: 64rem) {
      .helper {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class CredentialTestHelper {
  private readonly baseUrl = injectPublicApiUrl();

  protected readonly pingWithApiKey = withBaseUrl(PING_WITH_API_KEY_CURL, this.baseUrl);
  protected readonly tokenRequest = withBaseUrl(TOKEN_REQUEST_CURL, this.baseUrl);
  protected readonly pingWithAccessToken = withBaseUrl(PING_WITH_ACCESS_TOKEN_CURL, this.baseUrl);
}
