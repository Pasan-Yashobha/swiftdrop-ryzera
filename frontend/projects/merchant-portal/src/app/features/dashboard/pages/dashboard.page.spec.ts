import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../../core/http/error.interceptor';
import { OrderStats } from '../../../core/models/order.model';
import { buttonByText, element } from '../../../core/testing/dom';
import { anOrder, aPageOf, someStats } from '../../orders/testing/order-data';
import { DashboardPage } from './dashboard.page';

const STATS_URL = '/api/v1/merchants/me/orders/stats';
const LIST_URL = '/api/v1/merchants/me/orders';

describe('DashboardPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function create(): ComponentFixture<DashboardPage> {
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    return fixture;
  }

  function respond(
    fixture: ComponentFixture<DashboardPage>,
    stats: OrderStats,
    orders = [anOrder(), anOrder({ id: 'o-2', trackingNo: 'SD24000124', status: 'DELIVERED' })],
  ): void {
    http.expectOne(STATS_URL).flush(stats);
    http.expectOne((request) => request.url === LIST_URL).flush(aPageOf(orders));
    fixture.detectChanges();
  }

  function text(fixture: ComponentFixture<DashboardPage>): string {
    return (element(fixture).textContent ?? '').replace(/\s+/g, ' ');
  }

  it('asks for the statistics and the five newest live orders, and shows a loading state meanwhile', () => {
    const fixture = create();

    const list = http.expectOne((request) => request.url === LIST_URL);
    expect(list.request.params.get('size')).toBe('5');
    expect(list.request.params.has('sandbox')).toBeFalse();
    expect(element(fixture).querySelector('[role="status"]')?.textContent).toContain('Loading');
    expect(element(fixture).querySelectorAll('.dash__kpi--loading').length).toBe(4);

    list.flush(aPageOf([]));
    http.expectOne(STATS_URL).flush(someStats());
  });

  it('shows the four totals', () => {
    const fixture = create();
    respond(fixture, someStats({ total: 1234, inProgress: 5, delivered: 6, failed: 1 }));

    const cards = Array.from(element(fixture).querySelectorAll('.dash__kpis .kpi')).map((card) => [
      card.querySelector('.kpi__label')?.textContent,
      card.querySelector('.kpi__value')?.textContent,
    ]);
    expect(cards).toEqual([
      ['Total orders', '1,234'],
      ['In progress', '5'],
      ['Delivered', '6'],
      ['Failed', '1'],
    ]);
  });

  it('shows the seven-day chart and where orders stand, in words and numbers, with links to the filtered list', () => {
    const fixture = create();
    respond(fixture, someStats());

    expect(element(fixture).querySelectorAll('app-orders-chart .chart__bar').length).toBe(7);
    const entries = Array.from(element(fixture).querySelectorAll('.share-legend__link'));
    expect(
      entries.map((entry) => [
        entry.querySelector('.share-legend__label')?.textContent,
        entry.querySelector('.share-legend__count')?.textContent,
        entry.querySelector('.share-legend__percent')?.textContent,
      ]),
    ).toEqual([
      ['Created', '3', '25%'],
      ['In transit', '2', '17%'],
      ['Delivered', '6', '50%'],
      ['Failed', '1', '8%'],
    ]);
    expect(entries[3].getAttribute('href')).toBe('/orders?status=FAILED');
    const parts = Array.from(element(fixture).querySelectorAll<HTMLElement>('.share-bar__part'));
    expect(parts[0].style.width).toBe('25%');
    expect(parts.map((part) => part.className)).toEqual([
      'share-bar__part share-bar__part--waiting',
      'share-bar__part share-bar__part--moving',
      'share-bar__part share-bar__part--delivered',
      'share-bar__part share-bar__part--failed',
    ]);
    expect(element(fixture).querySelector('.share-bar')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('marks the failed total when there are failed orders', () => {
    const fixture = create();
    respond(fixture, someStats());

    const failed = element(fixture).querySelectorAll('.dash__kpis .kpi')[3];
    expect(failed.classList).toContain('dash__kpi--alert');
  });

  it('lists the latest orders in a stacking table with links to their details', () => {
    const fixture = create();
    respond(fixture, someStats());

    const recent = element(fixture).querySelector('.dash__recent') as HTMLElement;
    expect(recent.querySelector('table')?.classList).toContain('table--stacked');
    const items = recent.querySelectorAll('tbody tr');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('SD24000123');
    expect(items[0].querySelector('td[data-label="Recipient"]')?.textContent).toBe('Nimali Perera');
    expect(items[0].querySelector('td[data-label="Created"]')?.textContent?.trim()).toBe(
      '30 Oct 2026, 1:30 pm',
    );
    expect(items[1].textContent).toContain('Delivered');
    expect(items[0].querySelector('a')?.getAttribute('href')).toBe(
      '/orders/a1b2c3d4-0000-4000-8000-000000000001',
    );
  });

  it('links to creating an order and to bulk upload', () => {
    const fixture = create();
    respond(fixture, someStats());

    const links = Array.from(element(fixture).querySelectorAll('.page-head a')).map((a) => [
      a.getAttribute('href'),
      a.className,
    ]);
    expect(links).toEqual([
      ['/orders/new', 'btn btn-primary'],
      ['/orders/bulk', 'btn btn-secondary'],
    ]);
    expect(element(fixture).querySelector('h1')?.textContent).toMatch(/^Good (morning|afternoon|evening)/);
  });

  it('says the figures are live-only and links to the sandbox orders', () => {
    const fixture = create();
    respond(fixture, someStats());

    expect(text(fixture)).toContain('These figures count live orders only.');
    expect(
      Array.from(element(fixture).querySelectorAll('a'))
        .find((a) => a.textContent?.includes('test orders'))
        ?.getAttribute('href'),
    ).toBe('/orders?sandbox=sandbox');
  });

  it('guides a brand-new merchant instead of showing empty charts', () => {
    const fixture = create();
    respond(
      fixture,
      someStats({ total: 0, byStatus: {}, inProgress: 0, delivered: 0, failed: 0 }),
      [],
    );

    const content = text(fixture);
    expect(element(fixture).querySelector('h2')?.textContent).toBe('Send your first parcel');
    expect(content).toContain('You have no live orders yet');
    const ways = Array.from(element(fixture).querySelectorAll('.dash-start__ways a')).map((a) => [
      a.querySelector('strong')?.textContent,
      a.getAttribute('href'),
    ]);
    expect(ways).toEqual([
      ['Create an order', '/orders/new'],
      ['Upload a spreadsheet', '/orders/bulk'],
      ['Connect your shop by API', '/developers/keys'],
    ]);
    const testLink = Array.from(element(fixture).querySelectorAll('a')).find(
      (a) => a.textContent === 'Send a test order',
    );
    expect(testLink?.getAttribute('href')).toBe('/orders/new?sandbox=true');
    const photo = element(fixture).querySelector('.dash-start img');
    expect(photo?.getAttribute('src')).toBe('img/photos/packing-order.webp');
    expect(photo?.getAttribute('alt')).toBe('');
    expect(element(fixture).querySelector('app-orders-chart')).toBeNull();
    expect(element(fixture).querySelector('.dash__kpis')).toBeNull();
    expect(content).not.toContain('These figures count');
  });

  it('shows the error with a retry that loads the data again', () => {
    const fixture = create();
    http.expectOne((request) => request.url === LIST_URL).flush(aPageOf([]));
    http.expectOne(STATS_URL).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    expect(element(fixture).querySelector('[role="alert"]')?.textContent).toContain(
      'temporarily unavailable',
    );
    expect(element(fixture).querySelector('.kpi')).toBeNull();

    buttonByText(fixture, 'Try again').click();
    fixture.detectChanges();
    expect(element(fixture).querySelector('[role="alert"]')).toBeNull();
    respond(fixture, someStats());

    expect(element(fixture).querySelector('.kpi__value')?.textContent).toBe('12');
  });
});
