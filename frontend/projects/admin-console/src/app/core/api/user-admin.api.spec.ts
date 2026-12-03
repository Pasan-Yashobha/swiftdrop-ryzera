import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { aUser } from '../testing/platform-test-data';
import { aPage } from '../testing/test-data';
import { UserAdminApi } from './user-admin.api';

const BASE = '/api/v1/admin/users';

describe('UserAdminApi', () => {
  let api: UserAdminApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(UserAdminApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists users with the role, the search and the paging', () => {
    let emails: string[] = [];
    api
      .list({ role: 'DISPATCHER', search: 'nimali', page: 2, size: 20 })
      .subscribe((page) => (emails = page.content.map((u) => u.email)));

    const request = http.expectOne((r) => r.url === BASE);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('role')).toBe('DISPATCHER');
    expect(request.request.params.get('search')).toBe('nimali');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('size')).toBe('20');
    request.flush(aPage([aUser()]));

    expect(emails).toEqual(['nimali@example.com']);
  });

  it('sends only the paging when no filter is set', () => {
    api.list({ role: null, search: '', page: 0, size: 20 }).subscribe();

    const request = http.expectOne((r) => r.url === BASE);
    expect(request.request.params.keys().sort()).toEqual(['page', 'size']);
    request.flush(aPage([]));
  });

  it('changes a role with PUT /role', () => {
    let role = '';
    api.changeRole('u-1', 'DISPATCHER').subscribe((user) => (role = user.role));

    const request = http.expectOne(`${BASE}/u-1/role`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ role: 'DISPATCHER' });
    request.flush(aUser({ role: 'DISPATCHER' }));

    expect(role).toBe('DISPATCHER');
  });

  it('unlocks an account with PUT /unlock', () => {
    let done = false;
    api.unlock('u-1').subscribe(() => (done = true));

    const request = http.expectOne(`${BASE}/u-1/unlock`);
    expect(request.request.method).toBe('PUT');
    request.flush(null);

    expect(done).toBeTrue();
  });
});
