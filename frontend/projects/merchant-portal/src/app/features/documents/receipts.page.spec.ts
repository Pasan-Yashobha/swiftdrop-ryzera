import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ReceiptsPage } from './receipts.page';

const RECEIPT = {
  id: 'f3b4f7c2-0000-4000-8000-000000000001',
  receiptNo: 'RCP-65989125-5562-4f10-9943-e2b83b4a9a66',
  parcelId: '9d2a1b77-0000-4000-8000-000000000002',
  trackingNumber: 'SD260916RNB0E',
  deliveredAt: '2026-12-05T09:10:00Z',
  totalAmount: 550,
  currency: 'LKR',
  generatedAt: '2026-12-05T09:11:00Z',
};

describe('ReceiptsPage', () => {
  let fixture: ComponentFixture<ReceiptsPage>;
  let http: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const receipts = () => http.expectOne((request) => request.url.endsWith('/receipts'));

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ReceiptsPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ReceiptsPage);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('shows a skeleton while loading', () => {
    expect(el().querySelector('app-skeleton')).not.toBeNull();
    receipts().flush({ items: [], page: 0, size: 20, totalElements: 0 });
  });

  it('lists receipts with a short number, a readable date and a download button, never a UUID', () => {
    receipts().flush({ items: [RECEIPT], page: 0, size: 20, totalElements: 1 });
    fixture.detectChanges();

    const text = el().textContent ?? '';
    expect(text).toContain('RCP-65989125');
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(text).toContain('5 Dec 2026, 2:40 pm');
    expect(text).toContain('SD260916RNB0E');
    expect(text).toContain('LKR 550.00');
    expect(el().querySelector('table.table--stacked td[data-label="Amount"]')).not.toBeNull();
    expect(Array.from(el().querySelectorAll('button')).some((b) => b.textContent?.includes('Download PDF'))).toBeTrue();
  });

  it('explains an empty list', () => {
    receipts().flush({ items: [], page: 0, size: 20, totalElements: 0 });
    fixture.detectChanges();

    expect(el().textContent).toContain('No receipts yet');
  });

  it('offers a retry after an error', () => {
    receipts().flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    const retry = Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.includes('Try again'))!;
    retry.click();
    receipts().flush({ items: [RECEIPT], page: 0, size: 20, totalElements: 1 });
    fixture.detectChanges();

    expect(el().textContent).toContain('SD260916RNB0E');
  });
});
