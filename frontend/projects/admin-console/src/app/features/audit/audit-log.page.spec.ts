import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { AuditLog } from '../../core/models/audit.model';
import { PageResponse } from '../../core/models/page.model';
import { buttonByText, element, inputByLabel, query, type } from '../../core/testing/dom';
import { anAuditLog, aUser, aVerification } from '../../core/testing/platform-test-data';
import { aPage } from '../../core/testing/test-data';
import { AuditLogPage } from './audit-log.page';

const BASE = '/api/v1/admin/audit-logs';
const USERS = '/api/v1/admin/users';

const kasun = aUser({ id: 'admin-7', fullName: 'Kasun Silva', email: 'ops@swiftdrop.example', role: 'ADMIN' });

describe('AuditLogPage', () => {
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

  afterEach(() => {
    document.querySelectorAll('dialog[open]').forEach((dialog) => (dialog as HTMLDialogElement).close());
    http.verify();
  });

  const listRequest = () => http.expectOne((r) => r.url === BASE && r.method === 'GET');

  const peopleRequest = () => http.expectOne((r) => r.url === USERS && r.method === 'GET');

  function create(page: PageResponse<AuditLog>): ComponentFixture<AuditLogPage> {
    const fixture = TestBed.createComponent(AuditLogPage);
    fixture.detectChanges();
    peopleRequest().flush(aPage([kasun]));
    listRequest().flush(page);
    fixture.detectChanges();
    return fixture;
  }

  function choose(fixture: ComponentFixture<AuditLogPage>, selector: string, value: string): void {
    const select = query<HTMLSelectElement>(fixture, selector);
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }

  function rows(fixture: ComponentFixture<AuditLogPage>): HTMLTableRowElement[] {
    return Array.from(element(fixture).querySelectorAll<HTMLTableRowElement>('tbody tr'));
  }

  it('lists what happened, who did it and what it concerned, in words', () => {
    const fixture = create(
      aPage([
        anAuditLog(),
        anAuditLog({
          id: 'a-2',
          seq: 2,
          action: 'USER_LOCKED',
          actorId: null,
          actorRole: null,
          entityType: 'USER',
          entityId: 'u-9',
          details: {},
        }),
      ]),
    );

    const table = rows(fixture);
    expect(table.length).toBe(2);
    expect(table[0].textContent).toContain('Merchant approved');
    expect(table[0].textContent).toContain('Kasun Silva');
    expect(table[0].textContent).toContain('ops@swiftdrop.example');
    expect(table[0].textContent).toContain('A merchant');
    expect(table[1].textContent).toContain('Account locked after wrong passwords');
    expect(table[1].textContent).toContain('Not recorded');
    const text = element(fixture).textContent ?? '';
    expect(text).toContain('2 records');
    expect(text).not.toMatch(/MERCHANT_APPROVED|USER_LOCKED|admin-7|m-100|2026-11-10T/);
  });

  it('still lists the records, without names, when the accounts cannot be loaded', () => {
    const fixture = TestBed.createComponent(AuditLogPage);
    fixture.detectChanges();
    peopleRequest().flush({ message: 'Boom' }, { status: 500, statusText: 'Server Error' });
    listRequest().flush(aPage([anAuditLog()]));
    fixture.detectChanges();

    expect(rows(fixture)[0].textContent).toContain('An administrator');
    expect(query(fixture, '#al-actor').tagName).toBe('INPUT');
  });

  it('shows an empty state when there are no records', () => {
    const fixture = create(aPage([]));

    expect(element(fixture).textContent).toContain('No records yet');
    expect(rows(fixture).length).toBe(0);
  });

  it('sends the filters to the API, with the dates as UTC instants, and starts at page 0', () => {
    const fixture = create(aPage([anAuditLog()]));

    choose(fixture, '#al-action', 'MERCHANT_APPROVED');
    choose(fixture, '#al-actor', 'admin-7');
    choose(fixture, '#al-entity-type', 'MERCHANT');
    type(query<HTMLInputElement>(fixture, '#al-entity-id'), ' m-100 ');
    type(inputByLabel(fixture, 'From'), '2026-11-01');
    type(inputByLabel(fixture, 'To'), '2026-11-10');
    buttonByText(fixture, 'Apply filters').click();

    const request = listRequest();
    const params = request.request.params;
    expect(params.get('action')).toBe('MERCHANT_APPROVED');
    expect(params.get('actor')).toBe('admin-7');
    expect(params.get('entityType')).toBe('MERCHANT');
    expect(params.get('entityId')).toBe('m-100');
    expect(params.get('from')).toBe('2026-11-01T00:00:00Z');
    expect(params.get('to')).toBe('2026-11-10T23:59:59.999Z');
    expect(params.get('page')).toBe('0');
    request.flush(aPage([]));
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('No records match');
  });

  it('offers the actions and people by name, not by code', () => {
    const fixture = create(aPage([anAuditLog()]));

    const actions = Array.from(query<HTMLSelectElement>(fixture, '#al-action').options).map((o) => o.text);
    expect(actions).toContain('Merchant approved');
    expect(actions.join(' ')).not.toMatch(/[A-Z]+_[A-Z]+/);
    const people = Array.from(query<HTMLSelectElement>(fixture, '#al-actor').options).map((o) => o.text.trim());
    expect(people).toEqual(['Anyone', 'Kasun Silva']);
  });

  it('does not search when the From date is after the To date', () => {
    const fixture = create(aPage([anAuditLog()]));

    type(inputByLabel(fixture, 'From'), '2026-11-10');
    type(inputByLabel(fixture, 'To'), '2026-11-01');
    buttonByText(fixture, 'Apply filters').click();
    fixture.detectChanges();

    http.expectNone((r) => r.url === BASE);
    expect(element(fixture).textContent).toContain('must not be after');
  });

  it('clears the filters and loads the first page again', () => {
    const fixture = create(aPage([anAuditLog()]));
    choose(fixture, '#al-actor', 'admin-7');
    buttonByText(fixture, 'Apply filters').click();
    listRequest().flush(aPage([anAuditLog()]));
    fixture.detectChanges();

    buttonByText(fixture, 'Clear filters').click();

    const request = listRequest();
    expect(request.request.params.keys().sort()).toEqual(['page', 'size']);
    request.flush(aPage([anAuditLog()]));
  });

  it('reports an intact log', () => {
    const fixture = create(aPage([anAuditLog()]));

    buttonByText(fixture, 'Check integrity').click();
    http.expectOne(`${BASE}/verify`).flush(aVerification({ checked: 42 }));
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('The log is intact');
    expect(element(fixture).textContent).toContain('All 42 records match');
  });

  it('reports where the log was changed', () => {
    const fixture = create(aPage([anAuditLog()]));

    buttonByText(fixture, 'Check integrity').click();
    http
      .expectOne(`${BASE}/verify`)
      .flush(aVerification({ valid: false, checked: 5, firstBrokenSeq: 5, reason: 'The record does not match its hash' }));
    fixture.detectChanges();

    const text = element(fixture).textContent ?? '';
    expect(text).toContain('Record 5 does not match');
    expect(text).toContain('The record does not match its hash');
  });

  it('opens the details in words, with references and hashes only under Technical details', () => {
    const fixture = create(aPage([anAuditLog()]));

    buttonByText(fixture, 'Details').click();
    fixture.detectChanges();

    const dialog = query<HTMLDialogElement>(fixture, 'app-audit-detail-dialog dialog');
    expect(dialog.open).toBeTrue();
    expect(dialog.querySelector('h2')?.textContent).toContain('Merchant approved');
    const facts = dialog.querySelector('.dialog__body > dl')?.textContent ?? '';
    expect(facts).toContain('Kasun Silva');
    expect(facts).not.toContain('admin-7');
    expect(dialog.textContent).toContain('Decided by');

    const technical = query<HTMLDetailsElement>(fixture, 'app-audit-detail-dialog details');
    expect(technical.open).toBeFalse();
    expect(technical.textContent).toContain('aaaaaaaa');
    expect(technical.textContent).not.toContain('a'.repeat(64));
    expect(technical.textContent).toContain('Concerning reference');
  });

  it('shows a message and lets the admin try again when loading fails', () => {
    const fixture = TestBed.createComponent(AuditLogPage);
    fixture.detectChanges();
    peopleRequest().flush(aPage([kasun]));
    listRequest().flush({ message: 'Boom' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(element(fixture).querySelector('app-error-alert [role="alert"]')).not.toBeNull();

    buttonByText(fixture, 'Try again').click();
    listRequest().flush(aPage([anAuditLog()]));
    fixture.detectChanges();

    expect(rows(fixture).length).toBe(1);
  });
});
