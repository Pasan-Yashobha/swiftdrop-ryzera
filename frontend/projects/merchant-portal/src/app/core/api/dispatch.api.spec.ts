import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { FakeEventSource } from '../testing/fake-event-source';
import { EVENT_SOURCE_FACTORY } from '../tracking/tracking.api';
import { DispatchApi } from './dispatch.api';

const BASE = '/api/v1/dispatch';

describe('DispatchApi', () => {
  let api: DispatchApi;
  let http: HttpTestingController;

  beforeEach(() => {
    FakeEventSource.reset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: EVENT_SOURCE_FACTORY, useValue: FakeEventSource.factory },
      ],
    });
    api = TestBed.inject(DispatchApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists the waiting parcels with paging and trimmed filters', () => {
    api.getUnassignedParcels(' Colombo ', 'SMALL').subscribe();

    const request = http.expectOne((r) => r.url === `${BASE}/parcels/unassigned`);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('zone')).toBe('Colombo');
    expect(request.request.params.get('size')).toBe('SMALL');
    expect(request.request.params.get('page')).toBe('0');
    expect(request.request.params.get('limit')).toBe('50');
    request.flush([]);
  });

  it('leaves blank filters out of the query', () => {
    api.getUnassignedParcels('  ', '').subscribe();

    const request = http.expectOne((r) => r.url === `${BASE}/parcels/unassigned`);
    expect(request.request.params.has('zone')).toBeFalse();
    expect(request.request.params.has('size')).toBeFalse();
    request.flush([]);
  });

  it('reads the courier workload board', () => {
    api.getCourierWorkloads().subscribe();

    expect(http.expectOne(`${BASE}/couriers/workload`).request.method).toBe('GET');
  });

  it('assigns manually and sends the idempotency key as a header', () => {
    api.assignManual('p-1', 'c-1', 'key-1').subscribe();

    const request = http.expectOne(`${BASE}/assignments`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ parcelId: 'p-1', courierId: 'c-1' });
    expect(request.request.headers.get('Idempotency-Key')).toBe('key-1');
  });

  it('omits the Idempotency-Key header when no key is given', () => {
    api.assignManual('p-1', 'c-1').subscribe();

    expect(http.expectOne(`${BASE}/assignments`).request.headers.has('Idempotency-Key')).toBeFalse();
  });

  it('auto-assigns with the strategy and the idempotency key', () => {
    api.autoAssign(['p-1', 'p-2'], 'ZONE_BASED', 'key-2').subscribe();

    const request = http.expectOne(`${BASE}/assignments/auto`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ parcelIds: ['p-1', 'p-2'], strategy: 'ZONE_BASED' });
    expect(request.request.headers.get('Idempotency-Key')).toBe('key-2');
  });

  it('reassigns a parcel with the new courier and the audit reason', () => {
    api.reassign('p-1', 'c-2', 'vehicle breakdown').subscribe();

    const request = http.expectOne(`${BASE}/assignments/p-1/reassign`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ newCourierId: 'c-2', reason: 'vehicle breakdown' });
  });

  it('filters the assignment history by parcel and courier', () => {
    api.getAssignments('p-1', 'c-1').subscribe();

    const request = http.expectOne((r) => r.url === `${BASE}/assignments`);
    expect(request.request.params.get('parcelId')).toBe('p-1');
    expect(request.request.params.get('courierId')).toBe('c-1');
    request.flush([]);
  });

  describe('live stream', () => {
    it('asks for a one-time stream ticket with the normal bearer-authenticated POST', () => {
      let ticket: unknown;

      api.requestStreamTicket().subscribe((value) => (ticket = value));
      const request = http.expectOne(`${BASE}/stream-ticket`);
      expect(request.request.method).toBe('POST');
      request.flush({ ticket: 'abc123', expiresInSeconds: 60 });

      expect(ticket).toEqual({ ticket: 'abc123', expiresInSeconds: 60 });
    });

    it('opens the event stream with the ticket in the query string', () => {
      api.createStream('abc123');

      expect(FakeEventSource.latest().url).toBe(`${BASE}/stream?ticket=abc123`);
    });

    it('encodes the ticket so it cannot change the URL', () => {
      api.createStream('a b/c+d&e=f');

      expect(FakeEventSource.latest().url).toBe(`${BASE}/stream?ticket=a%20b%2Fc%2Bd%26e%3Df`);
    });
  });
});
