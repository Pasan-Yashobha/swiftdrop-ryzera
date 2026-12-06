import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { APP_CONFIG } from '../../core/config/app-config';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { Receipt } from '../../core/models/document.model';
import { buttonByText, element, inputByLabel, query, type } from '../../core/testing/dom';
import { formatDateTime } from '../../shared/util/format';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { RECEIPTS_PAGE_SIZE, ReceiptsPage } from './receipts.page';

const RECEIPTS = '/api/v1/receipts';

const receipt: Receipt = {
  id: 'r-1',
  receiptNo: 'RCP-2026-000001',
  parcelId: 'p-1',
  trackingNumber: 'SD-1234-5678',
  deliveredAt: '2026-11-14T04:30:00Z',
  totalAmount: 550,
  currency: 'LKR',
  generatedAt: '2026-11-14T04:31:00Z',
};

describe('ReceiptsPage (admin)', () => {
  let http: HttpTestingController;
  let toasts: ToastService;

  function setUp(production = false): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { production, apiBase: '/api/v1', devLogin: false } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    toasts = TestBed.inject(ToastService);
    spyOn(toasts, 'success');
    spyOn(toasts, 'error');
  }

  afterEach(() => http.verify());

  const list = () => http.expectOne((r) => r.url === RECEIPTS && r.method === 'GET');

  function create(items: Receipt[], totalElements = items.length): ComponentFixture<ReceiptsPage> {
    const fixture = TestBed.createComponent(ReceiptsPage);
    fixture.detectChanges();
    list().flush({ items, page: 0, size: RECEIPTS_PAGE_SIZE, totalElements });
    fixture.detectChanges();
    return fixture;
  }

  const uuidReceipt: Receipt = {
    ...receipt,
    id: 'r-2',
    receiptNo: 'RCP-65989125-5562-4f10-9943-e2b83b4a9a66',
    trackingNumber: 'SD260313L929Y',
  };

  it('lists every receipt with its number, delivery time and total in words', () => {
    setUp();
    const fixture = create([receipt]);
    const row = element(fixture).querySelector('tbody tr') as HTMLElement;

    expect(row.textContent).toContain('RCP-2026-000001');
    expect(row.textContent).toContain(formatDateTime(receipt.deliveredAt));
    expect(row.textContent).toContain('LKR 550.00');
    expect(element(fixture).textContent).toContain('1 receipt');
  });

  it('shortens a receipt number built from an id and never shows the id', () => {
    setUp();
    const fixture = create([uuidReceipt]);
    const text = element(fixture).querySelector('table')?.textContent ?? '';

    expect(text).toContain('RCP-65989125');
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it('filters the page by receipt or tracking number', () => {
    setUp();
    const fixture = create([receipt, uuidReceipt]);
    type(inputByLabel(fixture, 'Receipt or tracking number'), 'sd2603 13l929y');
    fixture.detectChanges();

    expect(element(fixture).querySelectorAll('tbody tr').length).toBe(1);
    expect(element(fixture).textContent).toContain('1 match on this page, 2 receipts in all');

    type(inputByLabel(fixture, 'Receipt or tracking number'), 'nothing');
    fixture.detectChanges();
    expect(element(fixture).textContent).toContain('No receipts match');
    buttonByText(fixture, 'Clear filters').click();
    fixture.detectChanges();
    expect(element(fixture).querySelectorAll('tbody tr').length).toBe(2);
  });

  it('explains a date range that ends before it starts', () => {
    setUp();
    const fixture = create([receipt]);
    type(inputByLabel(fixture, 'Delivered from'), '2026-11-20');
    type(inputByLabel(fixture, 'Delivered until'), '2026-11-01');
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('Choose an end date on or after the start date.');
  });

  it('shows the receipt in a dialog with its references in technical details', () => {
    setUp();
    const fixture = create([uuidReceipt]);
    buttonByText(fixture, 'View').click();
    fixture.detectChanges();

    const dialog = query<HTMLDialogElement>(fixture, 'dialog');
    expect(dialog.open).toBeTrue();
    expect(dialog.querySelector('h2')?.textContent).toContain('RCP-65989125');
    expect(dialog.querySelector('details')?.hasAttribute('open')).toBeFalse();
    expect(dialog.textContent).toContain('Technical details');
    dialog.close();
  });

  it('shows the error with a retry when receipts cannot be loaded', () => {
    setUp();
    const fixture = TestBed.createComponent(ReceiptsPage);
    fixture.detectChanges();
    expect(element(fixture).textContent).toContain('Loading receipts');
    list().flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('We could not load the receipts');
    buttonByText(fixture, 'Try again').click();
    list().flush({ items: [receipt], page: 0, size: RECEIPTS_PAGE_SIZE, totalElements: 1 });
  });

  it('shows an empty state and pages through long lists', () => {
    setUp();
    expect(element(create([])).textContent).toContain('No receipts yet');

    const fixture = create([receipt], 45);
    expect(element(fixture).querySelector('app-pagination')).toBeTruthy();
  });

  it('downloads a receipt PDF', () => {
    setUp();
    const fixture = create([receipt]);
    spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
    const click = spyOn(HTMLAnchorElement.prototype, 'click');

    buttonByText(fixture, 'Download PDF').click();
    fixture.detectChanges();
    const busy = buttonByText(fixture, 'Preparing PDF');
    expect(busy.disabled).toBeTrue();
    expect(busy.getAttribute('aria-busy')).toBe('true');

    http.expectOne(`${RECEIPTS}/r-1/download`).flush(new Blob(['%PDF']));
    fixture.detectChanges();

    expect((click.calls.mostRecent().object as HTMLAnchorElement).download).toBe(
      'receipt-RCP-2026-000001.pdf',
    );
    expect(buttonByText(fixture, 'Download PDF').disabled).toBeFalse();
  });

  it('reports a failed download', () => {
    setUp();
    const fixture = create([receipt]);
    buttonByText(fixture, 'Download PDF').click();
    http
      .expectOne(`${RECEIPTS}/r-1/download`)
      .flush(null, { status: 404, statusText: 'Not Found' });

    expect(toasts.error).toHaveBeenCalledWith(
      'The PDF for receipt RCP-2026-000001 is not ready yet. Try again in a minute.',
    );
  });

  it('creates a test receipt whose total adds up the charges', () => {
    setUp();
    const fixture = create([]);
    type(inputByLabel(fixture, 'Customer account reference'), ' a0000000-0000-0000-0000-000000000004 ');
    type(inputByLabel(fixture, 'Discount'), '50');
    buttonByText(fixture, 'Create receipt').click();

    const post = http.expectOne('/api/v1/dev/receipts');
    expect(post.request.body).toEqual(
      jasmine.objectContaining({
        customerId: 'a0000000-0000-0000-0000-000000000004',
        baseAmount: 300,
        weightAmount: 200,
        sizeAmount: 50,
        discountAmount: 50,
        totalAmount: 500,
      }),
    );
    post.flush(receipt);
    list().flush({ items: [receipt], page: 0, size: RECEIPTS_PAGE_SIZE, totalElements: 1 });

    expect(toasts.success).toHaveBeenCalledWith('Receipt RCP-2026-000001 created.');
  });

  it('does not send a test receipt without a customer reference', () => {
    setUp();
    const fixture = create([]);
    buttonByText(fixture, 'Create receipt').click();
    fixture.detectChanges();

    http.expectNone('/api/v1/dev/receipts');
    expect(element(fixture).textContent).toContain('Paste the customer account reference.');
  });

  it('hides the test form in production builds', () => {
    setUp(true);
    const fixture = create([]);
    expect(element(fixture).textContent).not.toContain('Create a test receipt');
  });
});
