import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { RateCard, Zone } from '../../core/models/pricing.model';
import { buttonByText, element, inputByLabel, query, type } from '../../core/testing/dom';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { RateCardsPage } from './rate-cards.page';

const ZONES = '/api/v1/admin/zones';
const CARDS = '/api/v1/admin/rate-cards';

const colombo: Zone = { id: 'z-1', code: 'COLOMBO', name: 'Colombo', active: true };
const kandy: Zone = { id: 'z-2', code: 'KANDY', name: 'Kandy', active: true };
const jaffna: Zone = { id: 'z-3', code: 'JAFFNA', name: 'Jaffna', active: false };

const card: RateCard = {
  id: 'r-1',
  originZoneId: 'z-1',
  destinationZoneId: 'z-2',
  baseFee: 300,
  perKgFee: 100,
  smallSurcharge: 0,
  mediumSurcharge: 50,
  largeSurcharge: 120,
  expressMultiplier: 1.25,
  validFrom: '2026-01-01',
  validTo: null,
  active: true,
};

function page<T>(items: T[]) {
  return { items, page: 0, size: 100, totalElements: items.length };
}

function choose(fixture: ComponentFixture<unknown>, label: string, value: string): void {
  const select = inputByLabel(fixture, label) as unknown as HTMLSelectElement;
  select.value = value;
  select.dispatchEvent(new Event('change'));
}

describe('RateCardsPage', () => {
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

  function flushLists(zones: Zone[], cards: RateCard[]): void {
    http.expectOne((r) => r.url === ZONES && r.method === 'GET').flush(page(zones));
    http.expectOne((r) => r.url === CARDS && r.method === 'GET').flush(page(cards));
  }

  function create(zones: Zone[], cards: RateCard[]): ComponentFixture<RateCardsPage> {
    const fixture = TestBed.createComponent(RateCardsPage);
    fixture.detectChanges();
    flushLists(zones, cards);
    fixture.detectChanges();
    return fixture;
  }

  function openAdd(fixture: ComponentFixture<RateCardsPage>): void {
    buttonByText(fixture, 'Add rate card').click();
    fixture.detectChanges();
  }

  it('shows each card as a route between zone names, with money, dates and status in words', () => {
    const fixture = create([colombo, kandy], [card]);
    const row = element(fixture).querySelector('tbody tr') as HTMLElement;
    const text = row.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(text).toContain('Colombo to Kandy');
    expect(text).toContain('LKR 300.00');
    expect(text).toContain('+ LKR 100.00 per kg');
    expect(text).toContain('Medium LKR 50.00');
    expect(text).toContain('1.25 × Standard');
    expect(text).toContain('25% more');
    expect(text).toContain('From 1 Jan 2026');
    expect(text).toContain('No end date');
    expect(text).toContain('Active');
    expect(text).not.toContain('2026-01-01');
  });

  it('marks upcoming, expired and switched-off cards and filters by status', () => {
    const upcoming = { ...card, id: 'r-2', validFrom: '2999-01-01' };
    const expired = { ...card, id: 'r-3', validFrom: '2020-01-01', validTo: '2020-02-01' };
    const off = { ...card, id: 'r-4', active: false };
    const fixture = create([colombo, kandy], [card, upcoming, expired, off]);
    const text = element(fixture).querySelector('tbody')?.textContent ?? '';

    expect(text).toContain('Upcoming');
    expect(text).toContain('Expired');
    expect(text).toContain('Until 31 Jan 2020');
    expect(text).toContain('Switched off');

    choose(fixture, 'Status', 'upcoming');
    fixture.detectChanges();
    expect(element(fixture).querySelectorAll('tbody tr').length).toBe(1);
    expect(element(fixture).textContent).toContain('Showing 1 of 4 rate cards');
  });

  it('shows what a parcel costs on the card while the form is filled in', () => {
    const fixture = create([colombo, kandy], []);
    openAdd(fixture);
    expect(element(fixture).textContent).toContain('Enter the base fare and the price per kg');

    type(inputByLabel(fixture, 'Base fare'), '250');
    type(inputByLabel(fixture, 'Per kg'), '60');
    type(inputByLabel(fixture, 'Medium'), '50');
    type(inputByLabel(fixture, 'Express multiplier'), '1.5');
    fixture.detectChanges();

    const effect = query(fixture, '.effect').textContent?.replace(/\s+/g, ' ') ?? '';
    expect(effect).toContain('A 2 kg medium parcel');
    expect(effect).toContain('LKR 420.00, or LKR 630.00 by Express');
  });

  it('offers only active zones for a new card', () => {
    const fixture = create([colombo, kandy, jaffna], []);
    const options = Array.from(
      (inputByLabel(fixture, 'From zone') as unknown as HTMLSelectElement).options,
    ).map((option) => option.textContent?.trim());

    expect(options.some((text) => text?.includes('Jaffna'))).toBeFalse();
    expect(options.some((text) => text?.includes('Kandy'))).toBeTrue();
  });

  it('does not send a card without zones or fares and explains each rule', () => {
    const fixture = create([colombo, kandy], []);
    openAdd(fixture);
    buttonByText(fixture, 'Save rate card').click();
    fixture.detectChanges();

    http.expectNone((r) => r.method === 'POST');
    expect(element(fixture).textContent).toContain('Choose a zone from the list.');
    expect(element(fixture).textContent).toContain('Enter an amount in LKR, or 0 if there is none.');
  });

  it('explains an Express multiplier below 1', () => {
    const fixture = create([colombo, kandy], []);
    openAdd(fixture);
    type(inputByLabel(fixture, 'Express multiplier'), '0.5');
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('Use 1 or more; 1 means Express costs the same as Standard.');
  });

  it('rejects an end date before the start date and names the start date', () => {
    const fixture = create([colombo, kandy], []);
    openAdd(fixture);
    choose(fixture, 'From zone', 'z-1');
    choose(fixture, 'To zone', 'z-2');
    type(inputByLabel(fixture, 'Starts on'), '2026-12-01');
    type(inputByLabel(fixture, 'Ends on'), '2026-11-01');
    buttonByText(fixture, 'Save rate card').click();
    fixture.detectChanges();

    http.expectNone((r) => r.method === 'POST');
    expect(element(fixture).textContent).toContain(
      'Choose an end date after 1 Dec 2026, or leave it empty for no end date.',
    );
  });

  it('adds a card, sending numbers and null for an empty express multiplier', () => {
    const fixture = create([colombo, kandy], []);
    openAdd(fixture);
    choose(fixture, 'From zone', 'z-1');
    choose(fixture, 'To zone', 'z-2');
    type(inputByLabel(fixture, 'Base fare'), '250');
    type(inputByLabel(fixture, 'Per kg'), '80');
    type(inputByLabel(fixture, 'Starts on'), '2026-12-01');
    buttonByText(fixture, 'Save rate card').click();

    const post = http.expectOne((r) => r.url === CARDS && r.method === 'POST');
    expect(post.request.body).toEqual(
      jasmine.objectContaining({
        originZoneId: 'z-1',
        destinationZoneId: 'z-2',
        baseFee: 250,
        perKgFee: 80,
        expressMultiplier: null,
        validFrom: '2026-12-01',
        validTo: null,
      }),
    );
    post.flush({ ...card, id: 'r-2' });
    flushLists([colombo, kandy], []);

    expect(toasts.success).toHaveBeenCalledWith('Rate card for Colombo to Kandy saved.');
  });

  it('edits a card with PUT', () => {
    const fixture = create([colombo, kandy], [card]);
    buttonByText(fixture, 'Edit').click();
    fixture.detectChanges();
    buttonByText(fixture, 'Save changes').click();

    const put = http.expectOne((r) => r.url === `${CARDS}/r-1` && r.method === 'PUT');
    expect(put.request.body.expressMultiplier).toBe(1.25);
    put.flush(card);
    flushLists([colombo, kandy], [card]);
  });

  it('shows a server error at the top of the form', () => {
    const fixture = create([colombo, kandy], [card]);
    buttonByText(fixture, 'Edit').click();
    fixture.detectChanges();
    buttonByText(fixture, 'Save changes').click();
    http
      .expectOne((r) => r.url === `${CARDS}/r-1` && r.method === 'PUT')
      .flush(
        { status: 409, code: 'OVERLAP', message: 'Another card covers these dates.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();

    expect(query(fixture, '[data-form-alert]').textContent).toContain('Another card covers these dates.');
  });

  it('deactivates a card after confirmation and reports a failure', async () => {
    const fixture = create([colombo, kandy], [card]);
    buttonByText(fixture, 'Deactivate').click();
    fixture.detectChanges();

    const dialog = document.querySelector('dialog[open]') as HTMLDialogElement;
    expect(dialog.textContent).toContain('Deactivate the Colombo to Kandy rate card?');
    (dialog.querySelector('.btn-danger') as HTMLButtonElement).click();
    await fixture.whenStable();

    http
      .expectOne((r) => r.url === `${CARDS}/r-1` && r.method === 'DELETE')
      .flush(
        { status: 404, code: 'NOT_FOUND', message: 'Rate card not found.' },
        { status: 404, statusText: 'Not Found' },
      );
    expect(toasts.error).toHaveBeenCalledWith(
      'We could not deactivate the Colombo to Kandy rate card. Rate card not found.',
    );
  });
});
