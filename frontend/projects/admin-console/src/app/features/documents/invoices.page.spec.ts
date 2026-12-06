import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { APP_CONFIG } from '../../core/config/app-config';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { Invoice, InvoiceDetail } from '../../core/models/document.model';
import { buttonByText, element, inputByLabel, query, type } from '../../core/testing/dom';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { INVOICES_PAGE_SIZE, InvoicesPage } from './invoices.page';

const INVOICES = '/api/v1/invoices';

const invoice: Invoice = {
  id: 'i-1',
  invoiceNo: 'INV-2026-000001',
  merchantId: 'a0000000-0000-0000-0000-000000000002',
  merchantName: 'Lanka Crafts',
  periodStart: '2026-10-01',
  periodEnd: '2026-10-31',
  totalAmount: 1237.5,
  currency: 'LKR',
  lineCount: 2,
  generatedAt: '2026-11-01T02:00:00Z',
};

const detail: InvoiceDetail = {
  invoice,
  lines: [
    {
      lineNo: 1,
      parcelId: 'p-1',
      trackingNumber: 'SD-1',
      description: 'Colombo to Kandy, Standard',
      amount: 550,
    },
    {
      lineNo: 2,
      parcelId: 'p-2',
      trackingNumber: 'SD-2',
      description: 'Colombo to Kandy, Express',
      amount: 687.5,
    },
  ],
};

describe('InvoicesPage (admin)', () => {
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

  const list = () => http.expectOne((r) => r.url === INVOICES && r.method === 'GET');

  function create(items: Invoice[]): ComponentFixture<InvoicesPage> {
    const fixture = TestBed.createComponent(InvoicesPage);
    fixture.detectChanges();
    list().flush({ items, page: 0, size: INVOICES_PAGE_SIZE, totalElements: items.length });
    fixture.detectChanges();
    return fixture;
  }

  it('lists every invoice with the business name and the period in words', () => {
    setUp();
    const fixture = create([invoice]);
    const row = element(fixture).querySelector('tbody tr') as HTMLElement;

    expect(element(fixture).querySelector('thead')?.textContent).toContain('Business');
    expect(row.textContent).toContain('INV-2026-000001');
    expect(row.textContent).toContain('Lanka Crafts');
    expect(row.textContent).toContain('1 Oct 2026 to 31 Oct 2026');
    expect(row.textContent).toContain('LKR 1,237.50');
    expect(row.textContent).not.toContain('2026-10-01');
  });

  it('shortens an invoice number built from an id', () => {
    setUp();
    const fixture = create([{ ...invoice, invoiceNo: 'INV-4f2a9c10-5562-4f10-9943-e2b83b4a9a66' }]);
    expect(element(fixture).querySelector('tbody tr')?.textContent).toContain('INV-4F2A9C10');
  });

  it('filters the page by business name', () => {
    setUp();
    const fixture = create([invoice, { ...invoice, id: 'i-2', invoiceNo: 'INV-2', merchantName: 'Galle Tea House' }]);
    type(inputByLabel(fixture, 'Invoice number or business'), 'galle');
    fixture.detectChanges();

    const rows = element(fixture).querySelectorAll('tbody tr');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('Galle Tea House');
  });

  it('opens an invoice with its billed parcels and total', () => {
    setUp();
    const fixture = create([invoice]);

    buttonByText(fixture, 'View').click();
    fixture.detectChanges();
    const dialog = query<HTMLDialogElement>(fixture, 'dialog');
    expect(dialog.open).toBeTrue();
    expect(dialog.textContent).toContain('Loading the billed parcels');

    http.expectOne(`${INVOICES}/i-1`).flush(detail);
    fixture.detectChanges();
    expect(dialog.textContent).toContain('Colombo to Kandy, Express');
    expect(dialog.textContent).toContain('LKR 687.50');
    expect(dialog.querySelector('.doc-total')?.textContent).toContain('LKR 1,237.50');

    buttonByText(fixture, 'Close').click();
    fixture.detectChanges();
    expect(dialog.open).toBeFalse();
  });

  it('shows billed parcels that cannot be loaded with a retry', () => {
    setUp();
    const fixture = create([invoice]);
    buttonByText(fixture, 'View').click();
    http.expectOne(`${INVOICES}/i-1`).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    const dialog = query<HTMLDialogElement>(fixture, 'dialog');
    expect(dialog.textContent).toContain('We could not load the billed parcels');
    (Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent?.includes('Try again')) as HTMLButtonElement).click();
    http.expectOne(`${INVOICES}/i-1`).flush(detail);
    fixture.detectChanges();
    expect(dialog.textContent).toContain('Colombo to Kandy, Standard');
    dialog.close();
  });

  it('downloads the invoice PDF', () => {
    setUp();
    const fixture = create([invoice]);
    spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
    const click = spyOn(HTMLAnchorElement.prototype, 'click');

    buttonByText(fixture, 'Download PDF').click();
    fixture.detectChanges();
    expect(buttonByText(fixture, 'Preparing PDF').disabled).toBeTrue();
    http.expectOne(`${INVOICES}/i-1/download`).flush(new Blob(['%PDF']));

    expect((click.calls.mostRecent().object as HTMLAnchorElement).download).toBe(
      'invoice-INV-2026-000001.pdf',
    );
  });

  it('reports a failed download in words', () => {
    setUp();
    const fixture = create([invoice]);
    buttonByText(fixture, 'Download PDF').click();
    http.expectOne(`${INVOICES}/i-1/download`).flush(null, { status: 500, statusText: 'Server Error' });

    expect(toasts.error).toHaveBeenCalledWith(
      'We could not download invoice INV-2026-000001. Try again in a moment.',
    );
  });

  it('generates a test invoice from the prefilled lines', () => {
    setUp();
    const fixture = create([]);
    type(inputByLabel(fixture, 'Business owner account reference'), 'a0000000-0000-0000-0000-000000000002');
    type(inputByLabel(fixture, 'Business name'), ' Lanka Crafts ');
    buttonByText(fixture, 'Create invoice').click();

    const post = http.expectOne(`${INVOICES}/generate`);
    expect(post.request.body.merchantName).toBe('Lanka Crafts');
    expect(post.request.body.lines.length).toBe(2);
    expect(post.request.body.lines[1].amount).toBe(687.5);
    post.flush(invoice);
    list().flush({ items: [invoice], page: 0, size: INVOICES_PAGE_SIZE, totalElements: 1 });

    expect(toasts.success).toHaveBeenCalledWith(
      'Invoice INV-2026-000001 created for Lanka Crafts.',
    );
  });

  it('adds and removes billing lines and needs at least one', () => {
    setUp();
    const fixture = create([]);
    buttonByText(fixture, 'Add line').click();
    fixture.detectChanges();
    expect(element(fixture).textContent).toContain('Billing lines (3 of 50)');

    for (const label of ['Remove line 3', 'Remove line 2', 'Remove line 1']) {
      query(fixture, `[aria-label="${label}"]`).click();
      fixture.detectChanges();
    }
    expect(buttonByText(fixture, 'Create invoice').disabled).toBeTrue();
  });

  it('shows a server error from invoice generation', () => {
    setUp();
    const fixture = create([]);
    type(inputByLabel(fixture, 'Business owner account reference'), 'm-1');
    type(inputByLabel(fixture, 'Business name'), 'Lanka Crafts');
    buttonByText(fixture, 'Create invoice').click();
    http
      .expectOne(`${INVOICES}/generate`)
      .flush(
        { status: 409, code: 'PARCEL_ALREADY_BILLED', message: 'A parcel is already billed.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('A parcel is already billed.');
  });

  it('hides the test form in production builds', () => {
    setUp(true);
    const fixture = create([]);
    expect(element(fixture).textContent).not.toContain('Create a test invoice');
  });
});
