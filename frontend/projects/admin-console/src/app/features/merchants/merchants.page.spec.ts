import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { AdminMerchant } from '../../core/models/merchant.model';
import { buttonByText, element, query, type } from '../../core/testing/dom';
import { aMerchant } from '../../core/testing/platform-test-data';
import { aPage } from '../../core/testing/test-data';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { MerchantsPage } from './merchants.page';

const LIST_URL = '/api/v1/admin/merchants';

describe('MerchantsPage', () => {
  let http: HttpTestingController;
  let toasts: ToastService;

  const pending = aMerchant({ id: 'm-1', businessName: 'Lanka Crafts' });
  const approved = aMerchant({ id: 'm-2', businessName: 'Ceylon Tea Co', status: 'APPROVED' });
  const rejected = aMerchant({
    id: 'm-3',
    businessName: 'Galle Gems',
    status: 'REJECTED',
    decisionReason: 'Registration number does not match',
  });
  const suspended = aMerchant({
    id: 'm-4',
    businessName: 'Kandy Spices',
    status: 'SUSPENDED',
    decisionReason: 'Repeated chargebacks',
  });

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

  const listRequest = () => http.expectOne((r) => r.url === LIST_URL && r.method === 'GET');
  const rows = (fixture: ComponentFixture<MerchantsPage>) =>
    Array.from(element(fixture).querySelectorAll<HTMLTableRowElement>('tbody tr'));
  const openDialogButton = (selector: string) =>
    document.querySelector<HTMLButtonElement>(`dialog[open] ${selector}`);

  function create(merchants: AdminMerchant[]): ComponentFixture<MerchantsPage> {
    const fixture = TestBed.createComponent(MerchantsPage);
    fixture.detectChanges();
    listRequest().flush(aPage(merchants));
    fixture.detectChanges();
    return fixture;
  }

  /** Clicks the row's button of that name, answers the confirmation and returns once the decision was sent. */
  async function confirmed(
    fixture: ComponentFixture<MerchantsPage>,
    row: number,
    action: string,
    confirmSelector = '.btn-primary',
  ): Promise<void> {
    Array.from(rows(fixture)[row].querySelectorAll('button'))
      .find((button) => button.textContent?.includes(action))
      ?.click();
    fixture.detectChanges();
    openDialogButton(confirmSelector)?.click();
    await fixture.whenStable();
  }

  it('lists the merchants with their status', () => {
    const fixture = create([pending, approved]);

    const [first, second] = rows(fixture);
    expect(first.textContent).toContain('Lanka Crafts');
    expect(first.textContent).toContain('PV12345');
    expect(first.textContent).toContain('owner@lankacrafts.example');
    expect(first.textContent).toContain('Colombo');
    expect(first.textContent).toContain('Pending');
    expect(second.textContent).toContain('Ceylon Tea Co');
    expect(second.textContent).toContain('Approved');
  });

  it('offers only the decisions the merchant status allows', () => {
    const fixture = create([pending, approved, rejected, suspended]);

    const actions = rows(fixture).map((row) =>
      Array.from(row.querySelectorAll('td[data-label="Actions"] button')).map((button) =>
        button.textContent?.trim().split(/\s+/)[0],
      ),
    );

    expect(actions).toEqual([['Approve', 'Reject'], ['Suspend'], ['Approve'], ['Reinstate']]);
  });

  it('shows why a merchant was rejected or suspended', () => {
    const fixture = create([rejected, suspended]);

    const [first, second] = rows(fixture);
    expect(first.textContent).toContain('Registration number does not match');
    expect(second.textContent).toContain('Repeated chargebacks');
  });

  it('filters by status and search and starts again from the first page', () => {
    const fixture = create([pending]);
    const status = query<HTMLSelectElement>(fixture, '#merchant-status');
    status.value = 'SUSPENDED';
    status.dispatchEvent(new Event('change'));
    type(query<HTMLInputElement>(fixture, '#merchant-search'), ' kandy ');

    buttonByText(fixture, 'Apply filters').click();

    const request = listRequest();
    expect(request.request.params.get('status')).toBe('SUSPENDED');
    expect(request.request.params.get('search')).toBe('kandy');
    expect(request.request.params.get('page')).toBe('0');
    request.flush(aPage([suspended]));
    fixture.detectChanges();
    expect(rows(fixture).length).toBe(1);
    expect(rows(fixture)[0].textContent).toContain('Kandy Spices');
  });

  it('shows an empty state when there are no merchants', () => {
    const fixture = create([]);

    expect(element(fixture).textContent).toContain('No merchants yet');
  });

  it('shows statuses and dates in plain words, never as codes', () => {
    const fixture = create([pending, suspended]);

    const text = element(fixture).textContent ?? '';
    expect(text).toContain('Suspended');
    expect(text).toContain('2 merchants');
    expect(text).not.toMatch(/PENDING|SUSPENDED|2026-11-10T/);
    const status = query<HTMLSelectElement>(fixture, '#merchant-status');
    expect(Array.from(status.options).map((o) => o.textContent?.trim())).toEqual([
      'All statuses',
      'Pending (applications)',
      'Approved',
      'Rejected',
      'Suspended',
    ]);
  });

  it('opens the business details from the name, with ids only under Technical details', () => {
    const fixture = create([pending]);

    buttonByText(fixture, 'Lanka Crafts').click();
    fixture.detectChanges();

    const dialog = query<HTMLDialogElement>(fixture, 'app-merchant-detail-dialog dialog');
    expect(dialog.open).toBeTrue();
    const text = dialog.textContent ?? '';
    expect(text).toContain('PV12345');
    expect(text).toContain('12 Galle Rd, Colombo');
    expect(text).toContain('077 123 4567');
    const technical = dialog.querySelector('details');
    expect(technical?.open).toBeFalse();
    expect(technical?.querySelector('summary')?.textContent).toContain('Technical details');
  });

  it('takes a decision from the detail view and shows the new status there', async () => {
    const fixture = create([pending]);
    buttonByText(fixture, 'Lanka Crafts').click();
    fixture.detectChanges();

    const detail = query<HTMLDialogElement>(fixture, 'app-merchant-detail-dialog dialog');
    Array.from(detail.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Approve')
      ?.click();
    fixture.detectChanges();
    query<HTMLButtonElement>(fixture, 'app-confirm-dialog dialog[open] .btn-primary').click();
    await fixture.whenStable();

    http.expectOne(`${LIST_URL}/m-1/approve`).flush({ ...pending, status: 'APPROVED' });
    fixture.detectChanges();

    expect(detail.textContent).toContain('Approved');
    expect(rows(fixture)[0].textContent).toContain('Approved');
  });

  it('shows the error and reloads on retry when the list cannot be loaded', () => {
    const fixture = TestBed.createComponent(MerchantsPage);
    fixture.detectChanges();
    listRequest().flush(
      { code: 'INTERNAL_ERROR', message: 'boom' },
      { status: 500, statusText: 'Server Error' },
    );
    fixture.detectChanges();
    expect(element(fixture).querySelector('app-error-alert')?.textContent).toContain(
      'Something went wrong',
    );

    buttonByText(fixture, 'Try again').click();
    listRequest().flush(aPage([pending]));
    fixture.detectChanges();

    expect(element(fixture).querySelector('app-error-alert [role="alert"]')).toBeNull();
    expect(rows(fixture).length).toBe(1);
  });

  it('approves a pending merchant after a confirmation and shows the new status', async () => {
    const fixture = create([pending]);

    await confirmed(fixture, 0, 'Approve');

    const request = http.expectOne(`${LIST_URL}/m-1/approve`);
    expect(request.request.method).toBe('POST');
    request.flush({ ...pending, status: 'APPROVED', decidedBy: 'admin-1' });
    fixture.detectChanges();

    expect(rows(fixture)[0].textContent).toContain('Approved');
    expect(toasts.success).toHaveBeenCalledWith('Lanka Crafts was approved.');
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const fixture = create([pending]);

    await confirmed(fixture, 0, 'Approve', '.btn-ghost');

    expect(rows(fixture)[0].textContent).toContain('Pending');
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it('reinstates a suspended merchant after a confirmation', async () => {
    const fixture = create([suspended]);

    await confirmed(fixture, 0, 'Reinstate');

    http.expectOne(`${LIST_URL}/m-4/reinstate`).flush({ ...suspended, status: 'APPROVED' });
    fixture.detectChanges();
    expect(rows(fixture)[0].textContent).toContain('Approved');
    expect(toasts.success).toHaveBeenCalledWith('Kandy Spices was reinstated.');
  });

  describe('decisions that need a reason', () => {
    async function openReasonDialog(
      fixture: ComponentFixture<MerchantsPage>,
      row: number,
      action: string,
    ): Promise<void> {
      Array.from(rows(fixture)[row].querySelectorAll('button'))
        .find((button) => button.textContent?.includes(action))
        ?.click();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    function writeReason(text: string): void {
      const box = document.querySelector<HTMLTextAreaElement>('dialog[open] textarea');
      if (!box) {
        throw new Error('The reason dialog is not open');
      }
      box.value = text;
      box.dispatchEvent(new Event('input'));
    }

    it('rejects with the reason the admin writes', async () => {
      const fixture = create([pending]);
      await openReasonDialog(fixture, 0, 'Reject');

      writeReason('  Business registration could not be verified  ');
      openDialogButton('button[type="submit"]')?.click();
      await fixture.whenStable();

      const request = http.expectOne(`${LIST_URL}/m-1/reject`);
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({
        reason: 'Business registration could not be verified',
      });
      request.flush({
        ...pending,
        status: 'REJECTED',
        decisionReason: 'Business registration could not be verified',
      });
      fixture.detectChanges();
      expect(rows(fixture)[0].textContent).toContain('Rejected');
      expect(rows(fixture)[0].textContent).toContain('Business registration could not be verified');
      expect(toasts.success).toHaveBeenCalledWith('Lanka Crafts was rejected.');
    });

    it('refuses a blank reason and keeps the dialog open', async () => {
      const fixture = create([pending]);
      await openReasonDialog(fixture, 0, 'Reject');

      writeReason('   ');
      openDialogButton('button[type="submit"]')?.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(document.querySelector('dialog[open]')).not.toBeNull();
      expect(document.querySelector('dialog[open]')?.textContent).toContain(
        'Reason for rejecting is required.',
      );
    });

    it('sends nothing when the admin cancels the reason dialog', async () => {
      const fixture = create([pending]);
      await openReasonDialog(fixture, 0, 'Reject');

      writeReason('Not now');
      openDialogButton('.btn-ghost')?.click();
      await fixture.whenStable();

      expect(document.querySelector('dialog[open]')).toBeNull();
      expect(rows(fixture)[0].textContent).toContain('Pending');
    });

    it('suspends an approved merchant with a reason', async () => {
      const fixture = create([approved]);
      await openReasonDialog(fixture, 0, 'Suspend');

      writeReason('Repeated chargebacks');
      openDialogButton('button[type="submit"]')?.click();
      await fixture.whenStable();

      const request = http.expectOne(`${LIST_URL}/m-2/suspend`);
      expect(request.request.body).toEqual({ reason: 'Repeated chargebacks' });
      request.flush({ ...approved, status: 'SUSPENDED', decisionReason: 'Repeated chargebacks' });
      fixture.detectChanges();
      expect(rows(fixture)[0].textContent).toContain('Suspended');
      expect(toasts.success).toHaveBeenCalledWith('Ceylon Tea Co was suspended.');
    });
  });

  it('shows the API error and leaves the row alone when a decision is refused', async () => {
    const fixture = create([pending]);

    await confirmed(fixture, 0, 'Approve');
    http.expectOne(`${LIST_URL}/m-1/approve`).flush(
      { code: 'INVALID_STATE', message: 'Merchant cannot be approved from APPROVED' },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    expect(toasts.error).toHaveBeenCalledWith('Merchant cannot be approved from APPROVED');
    expect(toasts.success).not.toHaveBeenCalled();
    expect(rows(fixture)[0].textContent).toContain('Pending');
    const approve = Array.from(rows(fixture)[0].querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Approve'),
    );
    expect(approve?.disabled).toBeFalse();
  });
});
