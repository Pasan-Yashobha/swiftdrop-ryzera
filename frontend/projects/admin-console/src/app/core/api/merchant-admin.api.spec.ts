import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { aMerchant } from '../testing/platform-test-data';
import { aPage } from '../testing/test-data';
import { MerchantAdminApi } from './merchant-admin.api';

const BASE = '/api/v1/admin/merchants';

describe('MerchantAdminApi', () => {
  let api: MerchantAdminApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(MerchantAdminApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists merchants with the status, the search and the paging', () => {
    let names: string[] = [];
    api
      .list({ status: 'PENDING', search: 'crafts', page: 1, size: 20 })
      .subscribe((page) => (names = page.content.map((m) => m.businessName)));

    const request = http.expectOne((r) => r.url === BASE);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('status')).toBe('PENDING');
    expect(request.request.params.get('search')).toBe('crafts');
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('size')).toBe('20');
    request.flush(aPage([aMerchant()]));

    expect(names).toEqual(['Lanka Crafts']);
  });

  it('sends only the paging when no filter is set', () => {
    api.list({ status: null, search: ' ', page: 0, size: 20 }).subscribe();

    const request = http.expectOne((r) => r.url === BASE);
    expect(request.request.params.keys().sort()).toEqual(['page', 'size']);
    request.flush(aPage([]));
  });

  it('approves a merchant', () => {
    let status = '';
    api.approve('m-1').subscribe((merchant) => (status = merchant.status));

    const request = http.expectOne(`${BASE}/m-1/approve`);
    expect(request.request.method).toBe('POST');
    request.flush(aMerchant({ status: 'APPROVED' }));

    expect(status).toBe('APPROVED');
  });

  it('rejects a merchant with the reason', () => {
    api.reject('m-1', 'Registration number does not match').subscribe();

    const request = http.expectOne(`${BASE}/m-1/reject`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ reason: 'Registration number does not match' });
  });

  it('suspends a merchant with the reason', () => {
    api.suspend('m-1', 'Chargebacks').subscribe();

    const request = http.expectOne(`${BASE}/m-1/suspend`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ reason: 'Chargebacks' });
  });

  it('reinstates a merchant', () => {
    api.reinstate('m-1').subscribe();

    const request = http.expectOne(`${BASE}/m-1/reinstate`);
    expect(request.request.method).toBe('POST');
  });
});
