import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { WebhookDeliveryPage } from '../../../core/models/webhook.model';
import { buttonByText, element } from '../../../core/testing/dom';
import { formatWhen } from '../../../shared/util/present';
import { aDelivery, aDeliveryPage } from '../testing/developer-spec-helpers';
import { WebhookDeliveryLog } from './webhook-delivery-log';

const DELIVERIES_URL = '/api/v1/merchants/me/webhook/deliveries';

describe('WebhookDeliveryLog', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const request = (page = 0) =>
    http.expectOne(
      (r) =>
        r.url === DELIVERIES_URL &&
        r.params.get('page') === String(page) &&
        r.params.get('size') === '20',
    );

  function create(page: WebhookDeliveryPage): ComponentFixture<WebhookDeliveryLog> {
    const fixture = TestBed.createComponent(WebhookDeliveryLog);
    fixture.detectChanges();
    request().flush(page);
    fixture.detectChanges();
    return fixture;
  }

  it('shows a loading placeholder until the log arrives', () => {
    const fixture = TestBed.createComponent(WebhookDeliveryLog);
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('Loading the delivery log');
    request().flush(aDeliveryPage([]));
  });

  it('lists each delivery with its event, time, outcome, attempts and last answer', () => {
    const fixture = create(
      aDeliveryPage([
        aDelivery(),
        aDelivery({
          id: 'delivery-2',
          eventType: 'parcel.status.failed',
          status: 'FAILED',
          attempts: 6,
          lastHttpStatus: null,
          durationMs: null,
          error: 'timeout',
        }),
      ]),
    );

    const rows = element(fixture).querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);
    const event = rows[0].querySelector('th');
    expect(event?.textContent).toContain('Delivered');
    expect(event?.querySelector('code[data-technical]')?.textContent).toBe(
      'parcel.status.delivered',
    );
    expect(rows[0].querySelector('[data-label="Sent"]')?.textContent?.trim()).toBe(
      formatWhen('2026-11-01T08:30:12Z'),
    );
    expect(rows[0].querySelector('[data-label="Outcome"] .badge--success')?.textContent).toContain(
      'Delivered',
    );
    expect(rows[0].querySelector('[data-label="Attempts"]')?.textContent?.trim()).toBe('1');
    const answer = rows[0].querySelector('[data-label="Last answer"]');
    expect(answer?.querySelector('[data-technical]')?.textContent).toBe('HTTP 200');
    expect(answer?.textContent).toContain('in 120 ms');

    expect(rows[1].querySelector('th')?.textContent).toContain('Delivery failed');
    expect(rows[1].querySelector('[data-label="Outcome"] .badge--danger')?.textContent).toContain(
      'Failed',
    );
    expect(rows[1].querySelector('[data-label="Outcome"]')?.textContent).toContain(
      'No answer within 5 seconds.',
    );
    expect(rows[1].querySelector('[data-label="Attempts"]')?.textContent?.trim()).toBe('6');
    expect(rows[1].querySelector('[data-label="Last answer"]')?.textContent?.trim()).toBe(
      'No answer',
    );
  });

  it('calls the test event and a retry by their names', () => {
    const fixture = create(
      aDeliveryPage([
        aDelivery({ eventType: 'webhook.test' }),
        aDelivery({
          id: 'delivery-2',
          status: 'RETRYING',
          attempts: 2,
          lastHttpStatus: 503,
          error: 'HTTP 503',
        }),
      ]),
    );

    const rows = element(fixture).querySelectorAll('tbody tr');
    expect(rows[0].querySelector('th')?.textContent).toContain('Test event');
    expect(rows[1].querySelector('[data-label="Outcome"]')?.textContent).toContain('Retrying');
    expect(rows[1].querySelector('[data-label="Outcome"]')?.textContent).toContain(
      'Your endpoint did not answer with a 2xx status.',
    );
    expect(rows[1].querySelector('[data-label="Outcome"]')?.textContent).not.toContain('HTTP');
  });

  it('keeps HTTP codes inside technical elements', () => {
    const fixture = create(aDeliveryPage([aDelivery({ lastHttpStatus: 500, error: 'HTTP 500' })]));

    const plain = Array.from(element(fixture).querySelectorAll('tbody td'))
      .map((cell) => {
        const copy = cell.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('[data-technical]').forEach((node) => node.remove());
        return copy.textContent ?? '';
      })
      .join(' ');
    expect(plain).not.toMatch(/HTTP\s?\d{3}/);
  });

  it('stacks below 40rem with a label for every cell', () => {
    const fixture = create(aDeliveryPage([aDelivery()]));

    expect(element(fixture).querySelector('table')?.classList).toContain('table--stacked');
    const labels = Array.from(element(fixture).querySelectorAll('tbody td')).map((td) =>
      td.getAttribute('data-label'),
    );
    expect(labels).toEqual(['Sent', 'Outcome', 'Attempts', 'Last answer']);
  });

  it('says there are no deliveries yet when the log is empty', () => {
    const fixture = create(aDeliveryPage([]));

    expect(element(fixture).textContent).toContain('No deliveries yet');
    expect(element(fixture).textContent).not.toContain('temporarily unavailable');
    expect(element(fixture).querySelector('table')).toBeNull();
  });

  it('says the log is temporarily unavailable, which is not the same as empty', () => {
    const fixture = create(aDeliveryPage([], { available: false }));

    const notice = element(fixture).querySelector('[role="status"]');
    expect(notice?.textContent).toContain('delivery log is temporarily unavailable');
    expect(element(fixture).textContent).not.toContain('No deliveries yet');
  });

  it('refreshes the current page on demand', () => {
    const fixture = create(aDeliveryPage([aDelivery()]));

    buttonByText(fixture, 'Refresh').click();
    fixture.detectChanges();
    expect(buttonByText(fixture, 'Refreshing...').disabled).toBeTrue();
    request().flush(aDeliveryPage([aDelivery(), aDelivery({ id: 'delivery-2' })]));
    fixture.detectChanges();

    expect(element(fixture).querySelectorAll('tbody tr').length).toBe(2);
    expect(buttonByText(fixture, 'Refresh').disabled).toBeFalse();
  });

  it('moves between pages and refreshes the page the user is on', () => {
    const fixture = create(aDeliveryPage([aDelivery()], { totalElements: 25, totalPages: 2 }));

    buttonByText(fixture, 'Next').click();
    request(1).flush(
      aDeliveryPage([aDelivery({ id: 'd21' })], { page: 1, totalElements: 25, totalPages: 2 }),
    );
    fixture.detectChanges();
    expect(element(fixture).textContent).toContain('Page 2 of 2');

    buttonByText(fixture, 'Refresh').click();
    request(1).flush(
      aDeliveryPage([aDelivery({ id: 'd21' })], { page: 1, totalElements: 25, totalPages: 2 }),
    );
    fixture.detectChanges();
    expect(element(fixture).textContent).toContain('Page 2 of 2');
  });

  it('shows an error with a retry when the request fails', () => {
    const fixture = TestBed.createComponent(WebhookDeliveryLog);
    fixture.detectChanges();
    request().flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('temporarily unavailable');
    buttonByText(fixture, 'Try again').click();
    request().flush(aDeliveryPage([aDelivery()]));
    fixture.detectChanges();

    expect(element(fixture).querySelectorAll('tbody tr').length).toBe(1);
  });
});
