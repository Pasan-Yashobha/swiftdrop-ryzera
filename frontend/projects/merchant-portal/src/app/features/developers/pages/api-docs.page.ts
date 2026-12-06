import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { StatusBadge } from '../../../shared/ui/status-badge/status-badge';
import {
  DOC_SECTIONS,
  docSegments,
  DocSegment,
  ERROR_CODES,
  OPENAPI_PATH,
  ORDER_FIELDS,
  ORDER_STATUS_DOCS,
  RATE_LIMIT_HEADERS,
  WEBHOOK_EVENT_DOCS,
  WEBHOOK_HEADERS,
  WEBHOOK_RETRY_DELAYS,
} from '../docs/api-docs.content';
import {
  ADVANCE_SANDBOX_CURL,
  CodeSample,
  CREATE_ORDER_BODY,
  CREATE_ORDER_CURL,
  CREATE_ORDER_RESPONSE,
  CREATE_ORDER_SAMPLES,
  ERROR_RESPONSE,
  FAIL_SANDBOX_CURL,
  GET_ORDER_CURL,
  LIST_ORDERS_CURL,
  SIGNATURE_VERIFICATION_SAMPLES,
  TOKEN_ERROR_RESPONSE,
  TOKEN_RESPONSE,
  WEBHOOK_PAYLOAD,
  WEBHOOK_REQUEST_EXAMPLE,
} from '../docs/api-docs.samples';
import { CodeTabs } from '../docs/code-tabs';
import { CopyButton } from '../../../shared/ui/copy-button/copy-button';
import { CodeBlock } from '../shared/code-block';
import {
  PING_WITH_ACCESS_TOKEN_CURL,
  PING_WITH_API_KEY_CURL,
  TOKEN_REQUEST_CURL,
  withBaseUrl,
} from '../shared/curl-samples';
import { DeveloperNav } from '../shared/developer-nav';
import { injectPublicApiUrl } from '../shared/public-api-url';

/**
 * The merchant API reference: static content with a table of contents. From 64rem the contents sit in a sticky
 * column and mark the section being read; below that they are a collapsible list at the top.
 */
@Component({
  selector: 'app-api-docs-page',
  imports: [NgTemplateOutlet, RouterLink, CopyButton, CodeBlock, CodeTabs, StatusBadge, DeveloperNav],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './api-docs.page.html',
  styleUrls: ['../shared/developers.css', './api-docs.page.css'],
})
export class ApiDocsPage {
  protected readonly baseUrl = injectPublicApiUrl();
  protected readonly openApiPath = OPENAPI_PATH;
  protected readonly sections = DOC_SECTIONS;
  protected readonly orderFields = ORDER_FIELDS;
  protected readonly orderStatuses = ORDER_STATUS_DOCS;
  protected readonly errorCodes = ERROR_CODES;
  protected readonly rateLimitHeaders = RATE_LIMIT_HEADERS;
  protected readonly webhookEvents = WEBHOOK_EVENT_DOCS;
  protected readonly webhookHeaders = WEBHOOK_HEADERS;
  protected readonly retryDelays = WEBHOOK_RETRY_DELAYS;
  protected readonly verificationSamples = SIGNATURE_VERIFICATION_SAMPLES;
  protected readonly createOrderSamples: readonly CodeSample[] = CREATE_ORDER_SAMPLES.map(
    (sample) => ({ ...sample, code: withBaseUrl(sample.code, this.baseUrl) }),
  );
  protected readonly samples = {
    ping: withBaseUrl(PING_WITH_API_KEY_CURL, this.baseUrl),
    tokenRequest: withBaseUrl(TOKEN_REQUEST_CURL, this.baseUrl),
    pingWithToken: withBaseUrl(PING_WITH_ACCESS_TOKEN_CURL, this.baseUrl),
    createOrderCurl: withBaseUrl(CREATE_ORDER_CURL, this.baseUrl),
    createOrderBody: CREATE_ORDER_BODY,
    createOrderResponse: CREATE_ORDER_RESPONSE,
    getOrder: withBaseUrl(GET_ORDER_CURL, this.baseUrl),
    listOrders: withBaseUrl(LIST_ORDERS_CURL, this.baseUrl),
    advance: withBaseUrl(ADVANCE_SANDBOX_CURL, this.baseUrl),
    failSandbox: withBaseUrl(FAIL_SANDBOX_CURL, this.baseUrl),
    tokenResponse: TOKEN_RESPONSE,
    tokenError: TOKEN_ERROR_RESPONSE,
    error: ERROR_RESPONSE,
    webhookRequest: WEBHOOK_REQUEST_EXAMPLE,
    webhookPayload: WEBHOOK_PAYLOAD,
  };

  /** Only the narrow layout collapses the table of contents; on wide screens it is always shown. */
  protected readonly tocOpen = signal(false);
  /** The section the reader is in, marked in the table of contents. */
  protected readonly activeId = signal<string>(DOC_SECTIONS[0].id);

  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly content = viewChild<ElementRef<HTMLElement>>('content');
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment);

  constructor() {
    // The router scrolls to the section named in the address (anchorScrolling); this moves focus there too.
    effect(() => {
      const id = this.fragment();
      if (id) {
        afterNextRender(() => this.reveal(id), { injector: this.injector });
      }
    });
    afterNextRender(() => this.followReading());
  }

  protected toggleToc(): void {
    this.tocOpen.update((open) => !open);
  }

  /** Text with `code` spans, for the reference tables. */
  protected segments(text: string): DocSegment[] {
    return docSegments(text);
  }

  private reveal(id: string): void {
    const target = this.document.getElementById(id);
    if (target) {
      target.focus({ preventScroll: true });
      if (this.sections.some((section) => section.id === id)) {
        this.activeId.set(id);
      }
    }
  }

  /** Marks the section whose heading most recently crossed the upper part of the screen. */
  private followReading(): void {
    const root = this.content()?.nativeElement;
    const view = this.document.defaultView;
    if (!root || !view || typeof view.IntersectionObserver !== 'function') {
      return;
    }
    const headings = Array.from(root.querySelectorAll<HTMLElement>('section > h2[id]'));
    const observer = new view.IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          this.activeId.set(visible[0].target.id);
        }
      },
      { rootMargin: '-15% 0px -70% 0px' },
    );
    headings.forEach((heading) => observer.observe(heading));
    this.injector.get(DestroyRef).onDestroy(() => observer.disconnect());
  }
}
