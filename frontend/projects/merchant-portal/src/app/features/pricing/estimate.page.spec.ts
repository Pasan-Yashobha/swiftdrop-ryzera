import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Quote } from '../../core/models/pricing.model';
import { EstimatePage } from './estimate.page';

const ZONES = {
  items: [
    { id: 'z-1', code: 'COLOMBO', name: 'Colombo' },
    { id: 'z-2', code: 'KANDY', name: 'Kandy' },
  ],
  page: 0,
  size: 50,
  totalElements: 2,
};

const QUOTE: Quote = {
  quoteId: '65989125-5562-4f10-9943-e2b83b4a9a66',
  originZone: 'COLOMBO',
  destinationZone: 'KANDY',
  strategyUsed: 'STANDARD',
  currency: 'LKR',
  amounts: {
    baseAmount: 400,
    weightAmount: 150,
    sizeAmount: 0,
    expressAmount: 0,
    discountAmount: 0,
    totalAmount: 550,
  },
  promoCode: null,
  createdAt: '2026-12-05T14:51:00Z',
  expiresAt: '2026-12-05T15:06:00Z',
};

describe('EstimatePage', () => {
  let fixture: ComponentFixture<EstimatePage>;
  let http: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [EstimatePage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(EstimatePage);
    fixture.detectChanges();
    http.expectOne((request) => request.url.endsWith('/pricing/zones')).flush(ZONES);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  function select(label: string, value: string): void {
    const field = Array.from(el().querySelectorAll('label')).find((l) => l.textContent?.trim().startsWith(label));
    const control = el().querySelector<HTMLSelectElement>(`#${field!.htmlFor}`)!;
    control.value = value;
    control.dispatchEvent(new Event('change'));
  }

  it('lists the cities by name and labels every field', () => {
    const options = Array.from(el().querySelectorAll('select option')).map((o) => o.textContent?.trim());
    expect(options).toContain('Colombo');
    expect(options).not.toContain('COLOMBO');

    const weight = el().querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(weight.placeholder).toBe('e.g. 1.5');
    expect(weight.min).toBe('0.001');
    expect(weight.max).toBe('20');
    expect(el().querySelector('.input-group__affix')?.textContent).toContain('kg');
    expect(el().textContent).toContain('Promo code');
    expect(el().textContent).toContain('(optional)');
  });

  it('shows the price as a receipt with the valid-until time and no quote id', () => {
    select('From', 'COLOMBO');
    select('To', 'KANDY');
    el().querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    http.expectOne((request) => request.url.endsWith('/pricing/estimate')).flush(QUOTE);
    fixture.detectChanges();

    const card = el().querySelector('.price-card')!.textContent ?? '';
    expect(card).toContain('Colombo');
    expect(card).toContain('Kandy');
    expect(card).toContain('LKR 550.00');
    expect(card).toMatch(/Valid until 8:36\s?pm/);
    expect(card).not.toContain('65989125');
  });

  it('refuses a weight above 20 kg', () => {
    const weight = el().querySelector<HTMLInputElement>('input[type="number"]')!;
    weight.value = '25';
    weight.dispatchEvent(new Event('input'));
    weight.dispatchEvent(new Event('blur'));
    fixture.detectChanges();

    expect(el().textContent).toContain('We carry parcels up to 20 kg.');
  });
});
