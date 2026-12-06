import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { AdminUser } from '../../core/models/user.model';
import { signIn } from '../../core/testing/auth';
import { buttonByText, element, query, type } from '../../core/testing/dom';
import { aUser } from '../../core/testing/platform-test-data';
import { aPage } from '../../core/testing/test-data';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { UsersPage } from './users.page';

const LIST_URL = '/api/v1/admin/users';

describe('UsersPage', () => {
  let http: HttpTestingController;
  let toasts: ToastService;

  const customer = aUser({ id: 'u-1', fullName: 'Nimali Perera', email: 'nimali@example.com' });
  const courier = aUser({
    id: 'u-2',
    fullName: 'Kamal Silva',
    email: 'kamal@example.com',
    phone: null,
    role: 'COURIER',
  });
  /** The admin who is signed in during the specs (see aSession in test-data). */
  const me = aUser({ id: 'admin-1', fullName: 'Kasun Silva', email: 'ops@swiftdrop.example', role: 'ADMIN' });

  beforeEach(() => {
    sessionStorage.clear();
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
    signIn(http);
  });

  afterEach(() => {
    document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close());
    http.verify();
    sessionStorage.clear();
  });

  const listRequest = () => http.expectOne((r) => r.url === LIST_URL && r.method === 'GET');
  const rows = (fixture: ComponentFixture<UsersPage>) =>
    Array.from(element(fixture).querySelectorAll<HTMLTableRowElement>('tbody tr'));
  const picker = (fixture: ComponentFixture<UsersPage>, id: string) =>
    query<HTMLSelectElement>(fixture, `#user-role-${id}`);
  const openDialogButton = (selector: string) =>
    document.querySelector<HTMLButtonElement>(`dialog[open] ${selector}`);

  function create(users: AdminUser[]): ComponentFixture<UsersPage> {
    const fixture = TestBed.createComponent(UsersPage);
    fixture.detectChanges();
    listRequest().flush(aPage(users));
    fixture.detectChanges();
    return fixture;
  }

  function choose(fixture: ComponentFixture<UsersPage>, id: string, role: string): void {
    const select = picker(fixture, id);
    select.value = role;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('lists the accounts with their role in plain words', () => {
    const fixture = create([customer, courier]);

    const [first, second] = rows(fixture);
    expect(first.textContent).toContain('Nimali Perera');
    expect(first.textContent).toContain('nimali@example.com');
    expect(first.textContent).toContain('077 123 4567');
    expect(first.querySelector('[data-label="Role"]')?.textContent?.trim()).toBe('Customer');
    expect(picker(fixture, 'u-1').value).toBe('CUSTOMER');
    expect(second.textContent).toContain('Kamal Silva');
    expect(second.textContent).toContain('Not given');
    expect(second.querySelector('[data-label="Role"]')?.textContent?.trim()).toBe('Courier');
    expect(picker(fixture, 'u-2').value).toBe('COURIER');
    expect(element(fixture).textContent).toContain('2 accounts');
    expect(element(fixture).textContent).not.toMatch(/CUSTOMER|COURIER/);
  });

  it('does not let the signed-in admin change their own role', () => {
    const fixture = create([me, customer]);

    expect(picker(fixture, 'admin-1').disabled).toBeTrue();
    expect(picker(fixture, 'admin-1').title).toContain('own role');
    expect(picker(fixture, 'u-1').disabled).toBeFalse();
  });

  it('filters by role and search and starts again from the first page', () => {
    const fixture = create([customer]);
    const role = query<HTMLSelectElement>(fixture, '#user-role-filter');
    role.value = 'COURIER';
    role.dispatchEvent(new Event('change'));
    type(query<HTMLInputElement>(fixture, '#user-search'), ' kamal ');

    buttonByText(fixture, 'Apply filters').click();

    const request = listRequest();
    expect(request.request.params.get('role')).toBe('COURIER');
    expect(request.request.params.get('search')).toBe('kamal');
    expect(request.request.params.get('page')).toBe('0');
    request.flush(aPage([courier]));
    fixture.detectChanges();
    expect(rows(fixture).length).toBe(1);
    expect(rows(fixture)[0].textContent).toContain('Kamal Silva');
  });

  it('shows an empty state when there are no accounts', () => {
    const fixture = create([]);

    expect(element(fixture).textContent).toContain('No accounts yet');
  });

  it('offers to clear the filters when nothing matches them', () => {
    const fixture = create([customer]);
    type(query<HTMLInputElement>(fixture, '#user-search'), 'nobody');
    buttonByText(fixture, 'Apply filters').click();
    listRequest().flush(aPage([]));
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('No accounts match');

    buttonByText(fixture, 'Clear filters').click();
    const request = listRequest();
    expect(request.request.params.has('search')).toBeFalse();
    request.flush(aPage([customer]));
  });

  it('shows the error and reloads on retry when the list cannot be loaded', () => {
    const fixture = TestBed.createComponent(UsersPage);
    fixture.detectChanges();
    listRequest().flush(
      { code: 'FORBIDDEN', message: 'Admins only' },
      { status: 403, statusText: 'Forbidden' },
    );
    fixture.detectChanges();
    expect(element(fixture).querySelector('app-error-alert')?.textContent).toContain('Admins only');

    buttonByText(fixture, 'Try again').click();
    listRequest().flush(aPage([customer]));
    fixture.detectChanges();

    expect(rows(fixture).length).toBe(1);
  });

  it('changes a role after a confirmation and shows the new role', async () => {
    const fixture = create([customer]);

    choose(fixture, 'u-1', 'DISPATCHER');
    expect(document.querySelector('dialog[open]')?.textContent).toContain(
      'Nimali Perera (nimali@example.com) changes from Customer to Dispatcher',
    );
    openDialogButton('.btn-primary')?.click();
    await fixture.whenStable();

    const request = http.expectOne(`${LIST_URL}/u-1/role`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ role: 'DISPATCHER' });
    request.flush({ ...customer, role: 'DISPATCHER' });
    fixture.detectChanges();

    expect(picker(fixture, 'u-1').value).toBe('DISPATCHER');
    expect(toasts.success).toHaveBeenCalledWith('Nimali Perera is now a dispatcher.');
  });

  it('asks more firmly before making someone an admin', () => {
    const fixture = create([customer]);

    choose(fixture, 'u-1', 'ADMIN');

    expect(openDialogButton('.btn-danger')).not.toBeNull();
    expect(openDialogButton('.btn-primary')).toBeNull();
  });

  it('puts the old role back and sends nothing when the confirmation is cancelled', async () => {
    const fixture = create([customer]);

    choose(fixture, 'u-1', 'ADMIN');
    openDialogButton('.btn-ghost')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(picker(fixture, 'u-1').value).toBe('CUSTOMER');
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it('shows the API error and puts the old role back when Identity refuses the change', async () => {
    const fixture = create([customer]);

    choose(fixture, 'u-1', 'COURIER');
    openDialogButton('.btn-primary')?.click();
    await fixture.whenStable();
    http.expectOne(`${LIST_URL}/u-1/role`).flush(
      { code: 'INVALID_STATE', message: 'Cannot demote the last administrator on the platform' },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    expect(toasts.error).toHaveBeenCalledWith('Cannot demote the last administrator on the platform');
    expect(picker(fixture, 'u-1').value).toBe('CUSTOMER');
    expect(picker(fixture, 'u-1').disabled).toBeFalse();
  });

  it('unlocks an account', () => {
    const fixture = create([customer]);

    buttonByText(fixture, 'Unlock').click();
    const request = http.expectOne(`${LIST_URL}/u-1/unlock`);
    expect(request.request.method).toBe('PUT');
    request.flush(null);

    expect(toasts.success).toHaveBeenCalledWith('Nimali Perera can sign in again.');
  });

  it('shows the API error when an account cannot be unlocked', () => {
    const fixture = create([customer]);

    buttonByText(fixture, 'Unlock').click();
    http
      .expectOne(`${LIST_URL}/u-1/unlock`)
      .flush({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404, statusText: 'Not Found' });

    expect(toasts.error).toHaveBeenCalledWith('User not found');
  });
});
