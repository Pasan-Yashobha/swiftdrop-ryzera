import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../../core/http/error.interceptor';
import { OrderDetail } from '../../../core/models/order.model';
import { buttonByText, element } from '../../../core/testing/dom';
import { anOrderDetail } from '../testing/order-data';
import { OrderDetailPage } from './order-detail.page';

const orderUrl = (id: string) => `/api/v1/merchants/me/orders/${id}`;

describe('OrderDetailPage', () => {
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

  function create(id = 'order-1'): ComponentFixture<OrderDetailPage> {
    const fixture = TestBed.createComponent(OrderDetailPage);
    fixture.componentRef.setInput('id', id);
    fixture.detectChanges();
    return fixture;
  }

  function show(order: OrderDetail = anOrderDetail()): ComponentFixture<OrderDetailPage> {
    const fixture = create();
    http.expectOne(orderUrl('order-1')).flush(order);
    fixture.detectChanges();
    return fixture;
  }

  /** Label/value pairs of the `<dl>` inside the section with the given heading. */
  function pairs(fixture: ComponentFixture<OrderDetailPage>, heading: string): Map<string, string> {
    const section = Array.from(element(fixture).querySelectorAll('section')).find(
      (candidate) => candidate.querySelector('h2')?.textContent?.trim() === heading,
    );
    const terms = Array.from(section?.querySelectorAll('dt') ?? []);
    return new Map(
      terms.map((term) => [
        term.textContent ?? '',
        (term.nextElementSibling?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      ]),
    );
  }

  const text = (fixture: ComponentFixture<OrderDetailPage>) =>
    (element(fixture).textContent ?? '').replace(/\s+/g, ' ');

  it('loads the order named by the route and shows a loading state meanwhile', () => {
    const fixture = create('abc');

    expect(element(fixture).querySelector('app-skeleton')?.textContent).toContain('Loading order');
    http.expectOne(orderUrl('abc')).flush(anOrderDetail());
    fixture.detectChanges();

    expect(element(fixture).querySelector('app-skeleton')).toBeNull();
  });

  it('loads the new order when the route id changes', () => {
    const fixture = create('first');
    http.expectOne(orderUrl('first')).flush(anOrderDetail());

    fixture.componentRef.setInput('id', 'second');
    fixture.detectChanges();

    http.expectOne(orderUrl('second')).flush(anOrderDetail({ trackingNo: 'SD24000999' }));
    fixture.detectChanges();
    expect(element(fixture).querySelector('h1')?.textContent).toContain('SD24000999');
  });

  it('makes the tracking number the heading, with the status and the order type beside it', () => {
    const fixture = show(anOrderDetail({ status: 'IN_TRANSIT' }));

    expect(element(fixture).querySelectorAll('h1').length).toBe(1);
    expect(element(fixture).querySelector('h1')?.textContent?.trim()).toBe('SD24000123');
    const badges = element(fixture).querySelector('.detail__badges')?.textContent ?? '';
    expect(badges).toContain('In transit');
    expect(badges).toContain('Live order');
    expect(text(fixture)).not.toContain('IN_TRANSIT');
  });

  it('shows the fee, the reference, the order type, the source and the times in Sri Lanka format', () => {
    const fixture = show();

    expect(element(fixture).querySelector('.detail__fee')?.textContent?.trim()).toBe('LKR 450.00');
    const facts = pairs(fixture, 'Delivery fee');
    expect(facts.get('Your reference')).toContain('ORDER-1001');
    expect(facts.get('Order type')).toBe('Live order');
    expect(facts.get('Source')).toBe('Created in this portal');
    expect(facts.get('Created')).toBe('30 Oct 2026, 1:30 pm');
    expect(facts.get('Last updated')).toBe('30 Oct 2026, 2:30 pm');
  });

  it('says in words that an order came through the API', () => {
    const fixture = show(anOrderDetail({ source: 'API' }));

    expect(pairs(fixture, 'Delivery fee').get('Source')).toBe('Created through the API');
  });

  it('never prints the tracking URL, but copies it and opens the public tracking page', () => {
    const fixture = show();

    expect(text(fixture)).not.toContain('localhost');
    expect(text(fixture)).not.toContain('http');
    const open = Array.from(element(fixture).querySelectorAll<HTMLAnchorElement>('a')).find((a) =>
      a.textContent?.includes('Open public tracking'),
    );
    expect(open?.getAttribute('href')).toBe('/track/SD24000123');
    expect(open?.target).toBe('_blank');
    expect(open?.rel).toContain('noopener');
    expect(
      Array.from(element(fixture).querySelectorAll('app-copy-button')).map((b) =>
        b.textContent?.trim(),
      ),
    ).toEqual(['Copy tracking link', 'Copy', 'Copy order ID']);
  });

  it('keeps the internal id in a closed Technical details disclosure, cut to 8 characters', () => {
    const fixture = show();

    const tech = element(fixture).querySelector('details') as HTMLDetailsElement;
    expect(tech.open).toBeFalse();
    expect(tech.querySelector('summary')?.textContent).toBe('Technical details');
    expect(tech.querySelector('.ref')?.textContent).toBe('A1B2C3D4');
    expect(text(fixture)).not.toContain('a1b2c3d4-0000');
  });

  it('shows the route, the recipient and the parcel with the weight in kg', () => {
    const fixture = show();

    expect(pairs(fixture, 'Recipient and parcel')).toEqual(
      new Map([
        ['Recipient', 'Nimali Perera'],
        ['Phone', '+94771234567'],
        ['Weight', '2.5 kg'],
        ['Size', 'Small'],
        ['What is inside', 'Phone case'],
        ['Note for the rider', 'Call on arrival'],
      ]),
    );
    expect(text(fixture)).toContain('12 Galle Rd Colombo 00300');
    expect(text(fixture)).toContain('45 Temple St Kandy 20000');
  });

  it('says so when optional details are missing', () => {
    const fixture = show(
      anOrderDetail({
        trackingNo: null,
        trackingUrl: null,
        externalRef: null,
        fee: null,
        notes: null,
        parcel: { weightKg: 1, size: 'LARGE', description: null },
        pickup: { addressLine: '1 A Rd', city: 'Colombo', postalCode: null },
      }),
    );

    expect(element(fixture).querySelector('h1')?.textContent?.trim()).toBe('Tracking number pending');
    expect(element(fixture).querySelector('.detail__fee')?.textContent?.trim()).toBe('Not priced yet');
    expect(pairs(fixture, 'Delivery fee').has('Your reference')).toBeFalse();
    expect(pairs(fixture, 'Recipient and parcel').get('What is inside')).toBe('Not given');
    expect(pairs(fixture, 'Recipient and parcel').get('Note for the rider')).toBe('None');
    expect(pairs(fixture, 'Recipient and parcel').get('Size')).toBe('Large');
    expect(text(fixture)).not.toContain('Open public tracking');
  });

  it('marks a test order in words', () => {
    const fixture = show(anOrderDetail({ sandbox: true }));

    expect(element(fixture).querySelector('.detail__badges')?.textContent).toContain('Test order');
    expect(pairs(fixture, 'Delivery fee').get('Order type')).toBe('Test order');
    expect(element(fixture).querySelector('.alert--info')?.textContent).toContain('This is a test order');
  });

  it('shows the failure reason prominently', () => {
    const fixture = show(
      anOrderDetail({ status: 'FAILED', failureReason: 'Recipient was not available' }),
    );

    const alert = element(fixture).querySelector('.alert--danger');
    expect(alert?.textContent).toContain('Why this delivery failed');
    expect(alert?.textContent).toContain('Recipient was not available');
  });

  it('shows no failure notice for orders that have not failed', () => {
    expect(element(show()).querySelector('.alert--danger')).toBeNull();
  });

  it('shows the status history as a timeline, newest first, starting with the current status', () => {
    const fixture = show(
      anOrderDetail({
        status: 'IN_TRANSIT',
        history: [
          {
            fromStatus: 'CREATED',
            toStatus: 'IN_TRANSIT',
            occurredAt: '2026-10-31T10:00:00Z',
            note: null,
          },
          { fromStatus: null, toStatus: 'CREATED', occurredAt: '2026-10-30T08:00:00Z', note: null },
        ],
      }),
    );

    const steps = Array.from(element(fixture).querySelectorAll('app-order-timeline li'));
    expect(steps.length).toBe(2);
    expect(steps[0].textContent).toContain('In transit');
    expect(steps[0].textContent).toContain('Current status');
    expect(steps[1].textContent).toContain('Created');
  });

  it('links back to the orders list', () => {
    const fixture = show();

    expect(element(fixture).querySelector('.detail__back')?.getAttribute('href')).toBe('/orders');
  });

  it('shows a not-found state when the order does not exist or belongs to someone else', () => {
    const fixture = create();

    http
      .expectOne(orderUrl('order-1'))
      .flush(
        { code: 'NOT_FOUND', message: 'Order not found' },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();

    const text = element(fixture).textContent ?? '';
    expect(text).toContain('Order not found');
    expect(text).toContain('belongs to another account');
    expect(element(fixture).querySelector('[role="alert"]')).toBeNull();
    expect(element(fixture).querySelector('app-empty-state a')?.getAttribute('href')).toBe(
      '/orders',
    );
  });

  it('shows other errors with a retry', () => {
    const fixture = create();
    http.expectOne(orderUrl('order-1')).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(element(fixture).querySelector('[role="alert"]')?.textContent).toContain(
      'temporarily unavailable',
    );

    buttonByText(fixture, 'Try again').click();
    fixture.detectChanges();
    http.expectOne(orderUrl('order-1')).flush(anOrderDetail());
    fixture.detectChanges();

    expect(element(fixture).querySelector('[role="alert"]')).toBeNull();
    expect(element(fixture).querySelector('h1')?.textContent).toContain('SD24000123');
  });
});
