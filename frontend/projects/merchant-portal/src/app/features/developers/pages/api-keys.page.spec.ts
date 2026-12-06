import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { element } from '../../../core/testing/dom';
import { anApiKey, anOAuthClient } from '../testing/developer-spec-helpers';
import { ApiKeysPage } from './api-keys.page';

describe('ApiKeysPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('shows API keys, OAuth clients and the credential test helper under clear headings', () => {
    const fixture = TestBed.createComponent(ApiKeysPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/merchants/me/api-keys').flush([anApiKey()]);
    http.expectOne('/api/v1/merchants/me/oauth-clients').flush([anOAuthClient()]);
    fixture.detectChanges();

    const headings = Array.from(element(fixture).querySelectorAll('h1, h2'))
      .filter((heading) => !heading.closest('dialog'))
      .map((heading) => heading.textContent?.trim());
    expect(headings).toEqual([
      'API keys',
      'Test and live',
      'API keys',
      'OAuth clients',
      'Test your credentials',
    ]);
    expect(element(fixture).querySelectorAll('tbody tr').length).toBe(2);
  });

  it('explains the two environments before the keys', () => {
    const fixture = TestBed.createComponent(ApiKeysPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/merchants/me/api-keys').flush([]);
    http.expectOne('/api/v1/merchants/me/oauth-clients').flush([]);
    fixture.detectChanges();

    const test = element(fixture).querySelector('[data-testid="env-test"]');
    const live = element(fixture).querySelector('[data-testid="env-live"]');
    expect(test?.textContent).toContain('Test keys create orders that no rider collects.');
    expect(test?.querySelector('code')?.textContent).toBe('sd_test_');
    expect(live?.textContent).toContain('Live keys create real deliveries.');
    expect(live?.querySelector('code')?.textContent).toBe('sd_live_');
    const order = Array.from(element(fixture).querySelectorAll('.envs, app-api-keys-section'));
    expect(order[0].classList).toContain('envs');
  });

  it('has the developer sub-navigation with API keys as the current page', () => {
    const fixture = TestBed.createComponent(ApiKeysPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/merchants/me/api-keys').flush([]);
    http.expectOne('/api/v1/merchants/me/oauth-clients').flush([]);

    const nav = element(fixture).querySelector('nav[aria-label="Developer tools"]');
    expect(nav?.classList).toContain('tabs');
    expect(element(fixture).querySelector('h1')?.textContent?.trim()).toBe('API keys');
  });
});
