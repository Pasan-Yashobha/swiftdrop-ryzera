import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { Zone } from '../../core/models/pricing.model';
import { buttonByText, element, inputByLabel, query, type } from '../../core/testing/dom';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { ZonesPage } from './zones.page';

const URL = '/api/v1/admin/zones';
const CARDS = '/api/v1/admin/rate-cards';

const colombo: Zone = { id: 'z-1', code: 'COLOMBO', name: 'Colombo', active: true };
const galle: Zone = {
  id: 'z-2',
  code: 'GALLE',
  name: 'Galle',
  description: 'Southern coast',
  active: false,
};

describe('ZonesPage', () => {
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
  const cardList = () => http.expectOne((r) => r.url === CARDS && r.method === 'GET');
  const page = <T>(items: T[]) => ({ items, page: 0, size: 100, totalElements: items.length });

  /** Answers the two requests of a (re)load: the zones and, for the counts, the rate cards. */
  function flushLoad(zones: Zone[], cards: unknown[] = []): void {
    cardList().flush(page(cards));
    list().flush(page(zones));
  }

  function openAdd(fixture: ComponentFixture<ZonesPage>): void {
    buttonByText(fixture, 'Add zone').click();
    fixture.detectChanges();
  }

  function create(zones: Zone[]): ComponentFixture<ZonesPage> {
    const fixture = TestBed.createComponent(ZonesPage);
    fixture.detectChanges();
    flushLoad(zones);
    fixture.detectChanges();
    return fixture;
  }

  const rows = (fixture: ComponentFixture<ZonesPage>) =>
    Array.from(element(fixture).querySelectorAll('tbody tr'));

  it('lists the zones with their rate card count and offers Deactivate only for active ones', () => {
    const fixture = TestBed.createComponent(ZonesPage);
    fixture.detectChanges();
    flushLoad(
      [colombo, galle],
      [
        { id: 'r-1', originZoneId: 'z-1', destinationZoneId: 'z-2' },
        { id: 'r-2', originZoneId: 'z-1', destinationZoneId: 'z-1' },
      ],
    );
    fixture.detectChanges();

    const [first, second] = rows(fixture);
    expect(first.textContent).toContain('COLOMBO');
    expect(first.textContent).toContain('2 rate cards');
    expect(first.textContent).toContain('Active');
    expect(first.textContent).toContain('Deactivate');
    expect(second.textContent).toContain('1 rate card');
    expect(second.textContent).toContain('Inactive');
    expect(second.textContent).toContain('Southern coast');
    expect(second.textContent).not.toContain('Deactivate');
    expect(second.classList).toContain('is-off');
    expect(element(fixture).textContent).toContain('2 zones, 1 active');
  });

  it('shows an empty state when there are no zones', () => {
    const fixture = create([]);
    expect(element(fixture).textContent).toContain('No zones yet');
    expect(element(fixture).querySelector('.empty button')?.textContent).toContain('Add zone');
  });

  it('still lists the zones when the rate cards cannot be counted', () => {
    const fixture = TestBed.createComponent(ZonesPage);
    fixture.detectChanges();
    cardList().flush(null, { status: 503, statusText: 'Unavailable' });
    list().flush(page([colombo]));
    fixture.detectChanges();

    expect(rows(fixture)[0].textContent).toContain('Not available');
  });

  it('shows a load failure with a retry', () => {
    const fixture = TestBed.createComponent(ZonesPage);
    fixture.detectChanges();
    cardList().flush(page([]));
    list().flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(element(fixture).textContent).toContain('We could not load the zones');

    buttonByText(fixture, 'Try again').click();
    flushLoad([colombo]);
    fixture.detectChanges();

    expect(rows(fixture).length).toBe(1);
  });

  it('does not send an invalid zone code and says how to fix it', () => {
    const fixture = create([]);
    openAdd(fixture);
    type(inputByLabel(fixture, 'Zone code'), 'colombo');
    type(inputByLabel(fixture, 'Name'), 'Colombo');
    buttonByText(fixture, 'Save zone').click();
    fixture.detectChanges();

    http.expectNone((r) => r.method === 'POST');
    expect(element(fixture).textContent).toContain('Use capital letters, for example COLOMBO.');
  });

  it('adds a zone, trimming the text, then reloads the list', () => {
    const fixture = create([]);
    openAdd(fixture);
    expect(query<HTMLDialogElement>(fixture, 'dialog').open).toBeTrue();
    type(inputByLabel(fixture, 'Zone code'), 'KANDY');
    type(inputByLabel(fixture, 'Name'), '  Kandy  ');
    buttonByText(fixture, 'Save zone').click();

    const post = http.expectOne((r) => r.url === URL && r.method === 'POST');
    expect(post.request.body).toEqual({ code: 'KANDY', name: 'Kandy', description: '' });
    post.flush({ id: 'z-3', code: 'KANDY', name: 'Kandy', active: true });
    flushLoad([]);

    expect(toasts.success).toHaveBeenCalledWith('Zone Kandy saved.');
    expect(query<HTMLDialogElement>(fixture, 'dialog').open).toBeFalse();
  });

  it('edits a zone with PUT and shows the server error on the field', () => {
    const fixture = create([colombo]);
    buttonByText(fixture, 'Edit').click();
    fixture.detectChanges();
    expect(inputByLabel(fixture, 'Name').value).toBe('Colombo');

    buttonByText(fixture, 'Save changes').click();
    http
      .expectOne((r) => r.url === `${URL}/z-1` && r.method === 'PUT')
      .flush(
        {
          status: 409,
          code: 'DUPLICATE_CODE',
          message: 'Zone code COLOMBO already exists.',
          details: [{ field: 'code', message: 'Choose a code no other zone uses.' }],
        },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();

    expect(query(fixture, '[role="alert"]').textContent).toContain('already exists');
    expect(element(fixture).textContent).toContain('Choose a code no other zone uses.');
  });

  it('deactivates a zone after confirmation', async () => {
    const fixture = create([colombo]);
    buttonByText(fixture, 'Deactivate').click();
    fixture.detectChanges();

    const dialog = document.querySelector('dialog[open]') as HTMLDialogElement;
    expect(dialog.textContent).toContain('Deactivate Colombo?');
    expect(dialog.textContent).toContain('can no longer get a price');
    (dialog.querySelector('.btn-danger') as HTMLButtonElement).click();
    await fixture.whenStable();

    http.expectOne((r) => r.url === `${URL}/z-1` && r.method === 'DELETE').flush(null);
    flushLoad([]);
    expect(toasts.success).toHaveBeenCalledWith('Zone Colombo deactivated.');
  });

  it('keeps the zone when the confirmation is cancelled', async () => {
    const fixture = create([colombo]);
    buttonByText(fixture, 'Deactivate').click();
    fixture.detectChanges();

    (document.querySelector('dialog[open] .btn-ghost') as HTMLButtonElement).click();
    await fixture.whenStable();

    http.expectNone((r) => r.method === 'DELETE');
    expect(document.querySelector('dialog[open]')).toBeNull();
  });
});
