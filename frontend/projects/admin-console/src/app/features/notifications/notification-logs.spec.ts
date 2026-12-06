import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { NotificationLog } from '../../core/models/notification.model';
import { PageResponse } from '../../core/models/page.model';
import { buttonByText, element, query } from '../../core/testing/dom';
import { aNotification, aPage } from '../../core/testing/test-data';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { NotificationLogs } from './notification-logs';

const LIST_URL = '/api/v1/admin/notifications';

describe('NotificationLogs', () => {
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
    spyOn(toasts, 'info');
    spyOn(toasts, 'error');
  });

  afterEach(() => http.verify());

  const listRequest = () => http.expectOne((r) => r.url === LIST_URL && r.method === 'GET');

  function create(page: PageResponse<NotificationLog>): ComponentFixture<NotificationLogs> {
    const fixture = TestBed.createComponent(NotificationLogs);
    fixture.detectChanges();
    listRequest().flush(page);
    fixture.detectChanges();
    return fixture;
  }

  function rows(fixture: ComponentFixture<NotificationLogs>): HTMLTableRowElement[] {
    return Array.from(element(fixture).querySelectorAll<HTMLTableRowElement>('tbody tr'));
  }

  const failed = aNotification({
    id: 'n-2',
    channel: 'SMS',
    recipient: '07X XXX 4567',
    templateKey: 'parcel.status.out_for_delivery.SMS',
    status: 'FAILED',
    attempts: 3,
    lastError: 'SMS provider is unavailable (ResourceAccessException)',
    sentAt: null,
  });

  it('loads the first page without filters and renders one row per notification', () => {
    const fixture = TestBed.createComponent(NotificationLogs);
    fixture.detectChanges();
    const request = listRequest();
    expect(request.request.params.keys().sort()).toEqual(['page', 'size']);
    expect(request.request.params.get('page')).toBe('0');
    expect(request.request.params.get('size')).toBe('20');
    request.flush(aPage([aNotification(), failed]));
    fixture.detectChanges();

    const [sent, failedRow] = rows(fixture);
    const cell = (row: HTMLElement, label: string) =>
      row.querySelector(`[data-label="${label}"]`)?.textContent?.replace(/\s+/g, ' ').trim();
    expect(rows(fixture).length).toBe(2);
    expect(cell(sent, 'Message')).toBe('Out for delivery');
    expect(cell(sent, 'Recipient')).toBe('k***@gmail.com');
    expect(cell(sent, 'Channel')).toBe('Email');
    expect(cell(sent, 'Outcome')).toBe('Sent');
    expect(sent.querySelector('[data-label="Outcome"] app-icon')).not.toBeNull();
    expect(sent.querySelector('[data-label="When"] time')?.getAttribute('datetime')).toBe('2026-11-14T08:00:00Z');
    expect(cell(sent, 'When')).toMatch(/^14 Nov 2026, \d{1,2}:\d{2} (am|pm)$/);
    expect(cell(failedRow, 'Channel')).toBe('Text message');
    expect(cell(failedRow, 'Outcome')).toBe('Not sent');
    expect(cell(failedRow, 'Attempts')).toBe('3');
    // Ids and raw provider errors stay out of the table.
    expect(element(fixture).querySelector('table')?.textContent).not.toContain('ResourceAccessException');
    expect(element(fixture).querySelector('table')?.textContent).not.toContain('parcel.status');
  });

  it('opens a details dialog with the failure reason in words and the ids behind Technical details', () => {
    const fixture = create(aPage([failed]));

    buttonByText(fixture, 'Details').click();
    fixture.detectChanges();

    const dialog = query<HTMLDialogElement>(fixture, 'dialog');
    expect(dialog.open).toBeTrue();
    expect(dialog.querySelector('h2')?.textContent).toBe('Out for delivery');
    expect(dialog.textContent).toContain('Why it was not sent');
    expect(dialog.textContent).toContain('The text message provider could not be reached or did not accept the message.');
    expect(dialog.textContent).not.toContain('ResourceAccessException');
    const tech = dialog.querySelector('details.tech') as HTMLDetailsElement;
    expect(tech.open).toBeFalse();
    expect(tech.textContent).toContain('Message reference');

    buttonByText(fixture, 'Close').click();
    fixture.detectChanges();
    expect(dialog.open).toBeFalse();
  });

  it('offers Send again only on messages that were not sent', () => {
    const fixture = create(
      aPage([
        aNotification({ id: 'a', status: 'SENT' }),
        aNotification({ id: 'b', status: 'PENDING' }),
        aNotification({ id: 'c', status: 'SKIPPED' }),
        failed,
      ]),
    );

    const withResend = rows(fixture).filter((row) =>
      Array.from(row.querySelectorAll('button')).some((b) => b.textContent?.includes('Send again')),
    );
    expect(withResend.map((row) => row.dataset['id'])).toEqual(['n-2']);
  });

  it('sends a failed message again, replaces the row and confirms with a toast', () => {
    const fixture = create(aPage([failed]));

    buttonByText(fixture, 'Send again').click();
    fixture.detectChanges();
    expect(buttonByText(fixture, 'Sending again').disabled).toBeTrue();
    const request = http.expectOne(`${LIST_URL}/n-2/resend`);
    expect(request.request.method).toBe('POST');
    request.flush({ ...failed, status: 'SENT', attempts: 4, lastError: null });
    fixture.detectChanges();

    const [row] = rows(fixture);
    expect(row.querySelector('[data-label="Outcome"]')?.textContent).toContain('Sent');
    expect(row.querySelector('[data-label="Attempts"]')?.textContent?.trim()).toBe('4');
    expect(Array.from(row.querySelectorAll('button')).some((b) => b.textContent?.includes('Send again'))).toBeFalse();
    expect(toasts.success).toHaveBeenCalledWith('Message to 07X XXX 4567 was sent again.');
  });

  it('shows the server message in a toast when sending again is refused (409)', () => {
    const fixture = create(aPage([failed]));

    buttonByText(fixture, 'Send again').click();
    http.expectOne(`${LIST_URL}/n-2/resend`).flush(
      {
        status: 409,
        code: 'INVALID_STATE',
        message: 'Notification is no longer FAILED',
        correlationId: 'c-1',
      },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    expect(toasts.error).toHaveBeenCalledWith('Notification is no longer FAILED');
    expect(buttonByText(fixture, 'Send again').disabled).toBeFalse();
  });

  it('applies outcome, channel, message and UTC date filters from the first page', () => {
    const fixture = create(aPage([aNotification()], { totalElements: 45, totalPages: 3 }));

    buttonByText(fixture, 'Next').click();
    listRequest().flush(aPage([aNotification()], { page: 1, totalElements: 45, totalPages: 3 }));
    fixture.detectChanges();

    const status = query<HTMLSelectElement>(fixture, '#nl-status');
    status.value = 'FAILED';
    status.dispatchEvent(new Event('change'));
    const channel = query<HTMLSelectElement>(fixture, '#nl-channel');
    channel.value = 'SMS';
    channel.dispatchEvent(new Event('change'));
    const eventType = query<HTMLSelectElement>(fixture, '#nl-event');
    expect(Array.from(eventType.options).map((o) => o.textContent?.trim())).toContain('Delivered');
    eventType.value = 'parcel.status.delivered';
    eventType.dispatchEvent(new Event('change'));
    const from = query<HTMLInputElement>(fixture, '#nl-from');
    from.value = '2026-11-01';
    from.dispatchEvent(new Event('input'));
    const to = query<HTMLInputElement>(fixture, '#nl-to');
    to.value = '2026-11-14';
    to.dispatchEvent(new Event('input'));
    buttonByText(fixture, 'Apply filters').click();

    const params = listRequest().request.params;
    expect(params.get('status')).toBe('FAILED');
    expect(params.get('channel')).toBe('SMS');
    expect(params.get('eventType')).toBe('parcel.status.delivered');
    expect(params.get('from')).toBe('2026-11-01T00:00:00Z');
    expect(params.get('to')).toBe('2026-11-14T23:59:59.999Z');
    expect(params.get('page')).toBe('0');
  });

  it('refuses a date range that ends before it starts', () => {
    const fixture = create(aPage([]));

    const from = query<HTMLInputElement>(fixture, '#nl-from');
    from.value = '2026-11-14';
    from.dispatchEvent(new Event('input'));
    const to = query<HTMLInputElement>(fixture, '#nl-to');
    to.value = '2026-11-01';
    to.dispatchEvent(new Event('input'));
    buttonByText(fixture, 'Apply filters').click();
    fixture.detectChanges();

    http.expectNone((r) => r.url === LIST_URL);
    expect(element(fixture).textContent).toContain('The From date must be on or before the To date.');
    expect(query(fixture, '#nl-to').getAttribute('aria-invalid')).toBe('true');
  });

  it('says when nothing has been sent yet', () => {
    const fixture = create(aPage([]));

    expect(element(fixture).textContent).toContain('No messages sent yet');
    expect(element(fixture).querySelector('table')).toBeNull();
  });

  it('shows a skeleton while loading and an error with a retry when the list fails', () => {
    const fixture = TestBed.createComponent(NotificationLogs);
    fixture.detectChanges();
    expect(element(fixture).querySelector('app-table-skeleton')).not.toBeNull();
    listRequest().flush({ message: 'boom' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('We could not load the messages');
    buttonByText(fixture, 'Try again').click();
    listRequest().flush(aPage([aNotification()]));
    fixture.detectChanges();
    expect(rows(fixture).length).toBe(1);
  });
});
