import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { AdminMerchant } from '../../core/models/merchant.model';
import { PageResponse } from '../../core/models/page.model';
import { WebhookDelivery } from '../../core/models/webhook.model';
import { buttonByText, element, query } from '../../core/testing/dom';
import { aDelivery, aDeliveryDetail, aPage } from '../../core/testing/test-data';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { durationLabel, groupAttemptErrors } from './delivery-detail-dialog';
import { merchantName, WebhookDeliveriesPage } from './webhook-deliveries.page';

const BASE = '/api/v1/admin/webhooks/deliveries';
const MERCHANTS = '/api/v1/admin/merchants';

function aMerchant(overrides: Partial<AdminMerchant> = {}): AdminMerchant {
  return {
    id: 'm-1',
    businessName: 'Lanka Crafts',
    businessRegNo: 'PV-1',
    contactEmail: 'shop@lankacrafts.lk',
    contactPhone: null,
    addressLine: null,
    city: 'Colombo',
    website: null,
    status: 'APPROVED',
    decisionReason: null,
    decidedAt: null,
    rateLimitPerMinute: 60,
    createdAt: '2026-11-01T08:00:00Z',
    updatedAt: '2026-11-01T08:00:00Z',
    ownerUserId: 'u-1',
    decidedBy: null,
    ...overrides,
  };
}

describe('WebhookDeliveriesPage', () => {
  let http: HttpTestingController;
  let toasts: ToastService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    toasts = TestBed.inject(ToastService);
    spyOn(toasts, 'success');
    spyOn(toasts, 'error');
  });

  afterEach(() => {
    // Close any modal left open so the next spec starts with an interactive page.
    document.querySelectorAll('dialog[open]').forEach((dialog) => (dialog as HTMLDialogElement).close());
    http.verify();
  });

  const listRequest = () => http.expectOne((r) => r.url === BASE && r.method === 'GET');
  const merchantRequest = () => http.expectOne((r) => r.url === MERCHANTS && r.method === 'GET');

  const merchants = [aMerchant(), aMerchant({ id: 'm-7', businessName: 'Galle Tea House' })];

  const failed = aDelivery({
    id: 'd-2',
    merchantId: 'm-7',
    eventType: 'parcel.status.failed',
    status: 'FAILED',
    attempts: 6,
    lastHttpStatus: 503,
    durationMs: null,
    error: 'HTTP 503',
  });

  function create(
    page: PageResponse<WebhookDelivery>,
    merchantPage: PageResponse<AdminMerchant> = aPage(merchants),
  ): ComponentFixture<WebhookDeliveriesPage> {
    const fixture = TestBed.createComponent(WebhookDeliveriesPage);
    fixture.detectChanges();
    merchantRequest().flush(merchantPage);
    listRequest().flush(page);
    fixture.detectChanges();
    return fixture;
  }

  function rows(fixture: ComponentFixture<WebhookDeliveriesPage>): HTMLTableRowElement[] {
    return Array.from(element(fixture).querySelectorAll<HTMLTableRowElement>('tbody tr'));
  }

  function cell(row: HTMLElement, label: string): string {
    return row.querySelector(`[data-label="${label}"]`)?.textContent?.trim() ?? '';
  }

  function rowButton(row: HTMLElement, text: string): HTMLButtonElement | undefined {
    return Array.from(row.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
  }

  function confirmDialog(fixture: ComponentFixture<unknown>): HTMLDialogElement {
    return query<HTMLDialogElement>(fixture, 'app-confirm-dialog dialog');
  }

  function confirmButton(fixture: ComponentFixture<unknown>, text: string): HTMLButtonElement {
    const button = rowButton(confirmDialog(fixture), text);
    if (!button) {
      throw new Error(`No "${text}" button in the confirm dialog`);
    }
    return button;
  }

  it('asks for the merchant list once, to name the businesses', () => {
    create(aPage([]));
    const params = http.match(() => true);
    expect(params.length).toBe(0);
  });

  it('renders each delivery in words: update, business, attempts, last answer and status', () => {
    const fixture = create(aPage([aDelivery(), failed]));

    const [ok, bad] = rows(fixture);
    expect(rows(fixture).length).toBe(2);
    expect(ok.querySelector('th')?.textContent?.trim()).toBe('Delivered');
    expect(cell(ok, 'Business')).toBe('Lanka Crafts');
    expect(cell(ok, 'Last answer')).toBe('Accepted (200)');
    expect(ok.querySelector('app-status-badge')?.textContent).toContain('Delivered');
    expect(bad.querySelector('th')?.textContent?.trim()).toBe('Delivery failed');
    expect(cell(bad, 'Business')).toBe('Galle Tea House');
    expect(cell(bad, 'Attempts')).toBe('6');
    expect(cell(bad, 'Last answer')).toBe('Server error (503)');
    expect(bad.querySelector('app-status-badge')?.textContent).toContain('Failed');

    const text = element(fixture).textContent ?? '';
    expect(text).not.toContain('parcel.status');
    expect(text).not.toContain('https://');
    expect(text).not.toContain('HTTP 503');
    expect(text).not.toContain('m-7');
    expect(text).toContain('2 deliveries');
  });

  it('still lists deliveries when the merchant names cannot be loaded', () => {
    const fixture = TestBed.createComponent(WebhookDeliveriesPage);
    fixture.detectChanges();
    merchantRequest().flush({ message: 'Boom' }, { status: 500, statusText: 'Server Error' });
    listRequest().flush(aPage([aDelivery()]));
    fixture.detectChanges();

    expect(cell(rows(fixture)[0], 'Business')).toBe('A business');
    expect(query<HTMLInputElement>(fixture, '#wd-merchant').tagName).toBe('INPUT');
  });

  it('shows Replay only on FAILED rows', () => {
    const fixture = create(
      aPage([
        aDelivery({ id: 'a', status: 'PENDING' }),
        aDelivery({ id: 'b', status: 'RETRYING' }),
        aDelivery({ id: 'c', status: 'DELIVERED' }),
        failed,
      ]),
    );

    const withReplay = rows(fixture).filter((row) => rowButton(row, 'Replay'));
    expect(withReplay.map((row) => row.dataset['id'])).toEqual(['d-2']);
  });

  it('offers the filters in words and sends them as query parameters', () => {
    const fixture = create(aPage([]));

    const status = query<HTMLSelectElement>(fixture, '#wd-status');
    expect(Array.from(status.options).map((o) => o.textContent?.trim())).toContain('Failed (gave up)');
    status.value = 'FAILED';
    status.dispatchEvent(new Event('change'));
    const merchant = query<HTMLSelectElement>(fixture, '#wd-merchant');
    expect(Array.from(merchant.options).map((o) => o.textContent?.trim())).toEqual([
      'Any business',
      'Galle Tea House',
      'Lanka Crafts',
    ]);
    merchant.value = 'm-7';
    merchant.dispatchEvent(new Event('change'));
    buttonByText(fixture, 'Apply filters').click();

    const params = listRequest().request.params;
    expect(params.get('status')).toBe('FAILED');
    expect(params.get('merchantId')).toBe('m-7');
    expect(params.has('eventType')).toBeFalse();
    expect(params.get('page')).toBe('0');
  });

  it('shows a clear-filters empty state when nothing matches', () => {
    const fixture = create(aPage([]));
    const event = query<HTMLSelectElement>(fixture, '#wd-event');
    event.value = 'invoice.generated';
    event.dispatchEvent(new Event('change'));
    buttonByText(fixture, 'Apply filters').click();
    const request = listRequest();
    expect(request.request.params.get('eventType')).toBe('invoice.generated');
    request.flush(aPage([]));
    fixture.detectChanges();
    expect(element(fixture).textContent).toContain('No deliveries match');
    expect(element(fixture).textContent).toContain('Clear filters');
  });

  it('asks for confirmation before replaying, then replays and updates the row', async () => {
    const fixture = create(aPage([failed]));

    rowButton(rows(fixture)[0], 'Replay')?.click();
    fixture.detectChanges();

    expect(confirmDialog(fixture).open).toBeTrue();
    expect(confirmDialog(fixture).textContent).toContain('Replay this webhook delivery?');
    expect(confirmDialog(fixture).textContent).toContain('"Delivery failed" update to Galle Tea House');
    http.expectNone(`${BASE}/d-2/replay`);

    confirmButton(fixture, 'Replay delivery').click();
    await fixture.whenStable();

    const request = http.expectOne(`${BASE}/d-2/replay`);
    expect(request.request.method).toBe('POST');
    request.flush({ ...failed, status: 'PENDING', replayCount: 1 }, { status: 202, statusText: 'Accepted' });
    fixture.detectChanges();

    expect(rows(fixture)[0].querySelector('app-status-badge')?.textContent).toContain('Pending');
    expect(rowButton(rows(fixture)[0], 'Replay')).toBeUndefined();
    expect(toasts.success).toHaveBeenCalledWith('Replay queued. The delivery is now pending.');
  });

  it('does not replay when the confirmation is cancelled', async () => {
    const fixture = create(aPage([failed]));

    rowButton(rows(fixture)[0], 'Replay')?.click();
    fixture.detectChanges();
    confirmButton(fixture, 'Cancel').click();
    await fixture.whenStable();

    http.expectNone(`${BASE}/d-2/replay`);
    expect(confirmDialog(fixture).open).toBeFalse();
  });

  it('shows the server message when the replay is refused (409)', async () => {
    const fixture = create(aPage([failed]));

    rowButton(rows(fixture)[0], 'Replay')?.click();
    fixture.detectChanges();
    confirmButton(fixture, 'Replay delivery').click();
    await fixture.whenStable();
    http.expectOne(`${BASE}/d-2/replay`).flush(
      {
        status: 409,
        code: 'INVALID_STATE',
        message: 'Delivery d-2 is already being retried',
        correlationId: 'c-9',
      },
      { status: 409, statusText: 'Conflict' },
    );

    expect(toasts.error).toHaveBeenCalledWith('Delivery d-2 is already being retried');
  });

  it('opens the detail dialog: attempts in words, raw material and references behind closed disclosures', () => {
    const fixture = create(aPage([aDelivery()]));

    // A click anywhere on the row opens it, like the Details button.
    query<HTMLElement>(fixture, 'tbody tr td[data-label="Business"]').click();
    fixture.detectChanges();
    const request = http.expectOne(`${BASE}/d-1`);
    expect(request.request.method).toBe('GET');
    request.flush(
      aDeliveryDetail({
        responseSnippet: '<html>teapot</html>',
        attemptLog: [
          {
            attemptNo: 1,
            attemptedAt: '2026-11-14T08:00:01Z',
            httpStatus: 503,
            durationMs: 40,
            outcome: 'RETRY',
            error: 'Service Unavailable',
          },
          {
            attemptNo: 2,
            attemptedAt: '2026-11-14T08:01:01Z',
            httpStatus: 200,
            durationMs: 120,
            outcome: 'SUCCESS',
            error: null,
          },
        ],
      }),
    );
    fixture.detectChanges();

    const dialog = query<HTMLDialogElement>(fixture, 'app-delivery-detail-dialog dialog');
    expect(dialog.open).toBeTrue();
    expect(dialog.querySelector('h2')?.textContent).toBe('Delivered to Lanka Crafts');

    const items = Array.from(dialog.querySelectorAll('.timeline__item'));
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Server error (503), took 40 ms');
    expect(items[0].textContent).toContain('Will retry');
    expect(items[1].textContent).toContain('Accepted (200), took 120 ms');

    const raw = dialog.querySelector<HTMLDetailsElement>('details.raw');
    expect(raw?.open).toBeFalse();
    expect(raw?.textContent).toContain('X-SwiftDrop-Event-Id');
    expect(raw?.textContent).toContain('https://shop.example/hooks/swiftdrop');
    expect(raw?.textContent).toContain('Try 1: Service Unavailable');
    const [payload, response] = Array.from(raw?.querySelectorAll('pre') ?? []);
    expect(payload.textContent).toBe(
      JSON.stringify(
        { id: 'e-1', type: 'parcel.status.delivered', data: { trackingNumber: 'SD-1' } },
        null,
        2,
      ),
    );
    expect(response.textContent?.trim()).toBe('<html>teapot</html>');
    expect(response.querySelector('html, body')).toBeNull();

    const tech = dialog.querySelector<HTMLDetailsElement>('details.tech');
    expect(tech?.open).toBeFalse();
    expect(tech?.textContent).toContain('Delivery reference');
  });

  it('offers Replay delivery inside the dialog for a failed delivery', () => {
    const fixture = create(aPage([failed]));

    rowButton(rows(fixture)[0], 'Details')?.click();
    fixture.detectChanges();
    http.expectOne(`${BASE}/d-2`).flush(aDeliveryDetail({ ...failed, attemptLog: [] }));
    fixture.detectChanges();

    const dialog = query<HTMLDialogElement>(fixture, 'app-delivery-detail-dialog dialog');
    expect(dialog.textContent).toContain('SwiftDrop gave up on this update');
    expect(rowButton(dialog, 'Replay delivery')).toBeDefined();
  });
});

describe('webhook helpers', () => {
  it('names the business or falls back to words', () => {
    const directory = new Map([['m-1', { businessName: 'Lanka Crafts' } as AdminMerchant]]);
    expect(merchantName(directory, 'm-1')).toBe('Lanka Crafts');
    expect(merchantName(directory, 'm-x')).toBe('A business');
  });

  it('says how long an attempt took', () => {
    expect(durationLabel(120)).toBe('took 120 ms');
    expect(durationLabel(2500)).toBe('took 2.5 s');
    expect(durationLabel(null)).toBe('');
  });

  it('joins tries in a row that failed the same way', () => {
    const attempt = (attemptNo: number, error: string | null) => ({
      attemptNo,
      attemptedAt: '2026-11-14T08:00:01Z',
      httpStatus: 503,
      durationMs: 40,
      outcome: 'RETRY' as const,
      error,
    });
    expect(
      groupAttemptErrors([attempt(1, 'Timed out'), attempt(2, 'Timed out'), attempt(3, 'Refused'), attempt(4, null)]),
    ).toEqual([
      { tries: 'Tries 1 to 2', error: 'Timed out' },
      { tries: 'Try 3', error: 'Refused' },
    ]);
  });
});
