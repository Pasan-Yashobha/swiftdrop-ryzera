import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { PromoCode } from '../../core/models/pricing.model';
import { buttonByText, element, inputByLabel, query, type } from '../../core/testing/dom';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { PromoCodesPage } from './promo-codes.page';

const URL = '/api/v1/admin/promo-codes';

const save10: PromoCode = {
  id: 'p-1',
  code: 'SAVE10',
  discountType: 'PERCENT',
  discountValue: 10,
  minOrderValue: 500,
  maxUses: 100,
  usedCount: 3,
  validFrom: '2026-01-01',
  validTo: null,
  active: true,
};

const flat200: PromoCode = {
  ...save10,
  id: 'p-2',
  code: 'FLAT200',
  discountType: 'FLAT',
  discountValue: 200,
  maxUses: null,
  active: false,
};

describe('PromoCodesPage', () => {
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
    document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close());
    http.verify();
  });

  const list = () => http.expectOne((r) => r.url === URL && r.method === 'GET');
  const page = (items: PromoCode[]) => ({ items, page: 0, size: 100, totalElements: items.length });

  function create(promos: PromoCode[]): ComponentFixture<PromoCodesPage> {
    const fixture = TestBed.createComponent(PromoCodesPage);
    fixture.detectChanges();
    list().flush(page(promos));
    fixture.detectChanges();
    return fixture;
  }

  function chooseType(fixture: ComponentFixture<PromoCodesPage>, value: 'PERCENT' | 'FLAT'): void {
    query<HTMLInputElement>(fixture, `input[type="radio"][value="${value}"]`).click();
    fixture.detectChanges();
  }

  function openAdd(fixture: ComponentFixture<PromoCodesPage>): void {
    buttonByText(fixture, 'Add promo code').click();
    fixture.detectChanges();
  }

  it('words percentage and fixed discounts, usage and validity', () => {
    const fixture = create([save10, flat200]);
    // Sorted by code: FLAT200 first.
    const [first, second] = Array.from(element(fixture).querySelectorAll('tbody tr'));

    expect(second.textContent).toContain('SAVE10');
    expect(second.textContent).toContain('10% off');
    expect(second.textContent).toContain('Fares from LKR 500.00');
    expect(second.textContent).toContain('3 of 100 used');
    expect(second.textContent).toContain('From 1 Jan 2026');
    expect(second.textContent).toContain('Active');
    expect(first.textContent).toContain('LKR 200 off');
    expect(first.textContent).toContain('3 used, no limit');
    expect(first.textContent).toContain('Switched off');
  });

  it('marks a code that reached its limit as used up', () => {
    const fixture = create([{ ...save10, usedCount: 100 }]);
    expect(element(fixture).querySelector('tbody tr')?.textContent).toContain('Used up');
  });

  it('shows an empty state that invites the first code', () => {
    const fixture = create([]);
    expect(element(fixture).textContent).toContain('No promo codes yet');
  });

  it('says what the code does before it is saved', () => {
    const fixture = create([]);
    openAdd(fixture);
    type(inputByLabel(fixture, 'Code'), 'welcome10');
    chooseType(fixture, 'FLAT');
    type(inputByLabel(fixture, 'Discount (LKR)'), '200');
    type(inputByLabel(fixture, 'Minimum fare'), '1000');
    type(inputByLabel(fixture, 'Usage limit'), '100');
    type(inputByLabel(fixture, 'Starts on'), '2026-12-05');
    type(inputByLabel(fixture, 'Ends on'), '2027-01-01');
    fixture.detectChanges();

    expect(query(fixture, '.effect').textContent?.replace(/\s+/g, ' ')).toContain(
      'WELCOME10 takes LKR 200 off fares of LKR 1,000.00 or more, for the first 100 bookings, from 5 Dec 2026 to 31 Dec 2026.',
    );
  });

  it('does not allow a percentage above 100', () => {
    const fixture = create([]);
    openAdd(fixture);
    type(inputByLabel(fixture, 'Code'), 'BIG');
    type(inputByLabel(fixture, 'Discount (%)'), '150');
    buttonByText(fixture, 'Save promo code').click();
    fixture.detectChanges();

    http.expectNone((r) => r.method === 'POST');
    expect(element(fixture).textContent).toContain(
      'Enter 100 or less; a discount cannot be more than the whole fare.',
    );
  });

  it('allows a fixed amount above 100 and sends an empty maximum as null', () => {
    const fixture = create([]);
    openAdd(fixture);
    type(inputByLabel(fixture, 'Code'), 'WELCOME');
    chooseType(fixture, 'FLAT');
    type(inputByLabel(fixture, 'Discount (LKR)'), '150');
    buttonByText(fixture, 'Save promo code').click();

    const post = http.expectOne((r) => r.url === URL && r.method === 'POST');
    expect(post.request.body).toEqual(
      jasmine.objectContaining({
        code: 'WELCOME',
        discountType: 'FLAT',
        discountValue: 150,
        maxUses: null,
        validTo: null,
      }),
    );
    post.flush({ ...flat200, code: 'WELCOME' });
    list().flush(page([]));

    expect(toasts.success).toHaveBeenCalledWith('Promo code WELCOME saved.');
  });

  it('rejects a code with spaces inside', () => {
    const fixture = create([]);
    openAdd(fixture);
    type(inputByLabel(fixture, 'Code'), 'SAVE 10');
    buttonByText(fixture, 'Save promo code').click();
    fixture.detectChanges();

    http.expectNone((r) => r.method === 'POST');
    expect(element(fixture).textContent).toContain('Use letters, numbers, - or _ only, with no spaces.');
  });

  it('edits a code with PUT and shows a server error', () => {
    const fixture = create([save10]);
    buttonByText(fixture, 'Edit').click();
    fixture.detectChanges();
    expect(inputByLabel(fixture, 'Code').value).toBe('SAVE10');

    buttonByText(fixture, 'Save changes').click();
    http
      .expectOne((r) => r.url === `${URL}/p-1` && r.method === 'PUT')
      .flush(
        {
          status: 400,
          code: 'VALIDATION_FAILED',
          message: 'Maximum uses is below the used count.',
        },
        { status: 400, statusText: 'Bad Request' },
      );
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('Maximum uses is below the used count.');
  });

  it('deactivates a code after confirmation', async () => {
    const fixture = create([save10]);
    buttonByText(fixture, 'Deactivate').click();
    fixture.detectChanges();

    const dialog = document.querySelector('dialog[open]') as HTMLDialogElement;
    expect(dialog.textContent).toContain('Deactivate SAVE10?');
    expect(dialog.textContent).toContain('will be told it is not valid');
    (dialog.querySelector('.btn-danger') as HTMLButtonElement).click();
    await fixture.whenStable();

    http.expectOne((r) => r.url === `${URL}/p-1` && r.method === 'DELETE').flush(null);
    list().flush(page([]));
    expect(toasts.success).toHaveBeenCalledWith('Promo code SAVE10 deactivated.');
  });
});
