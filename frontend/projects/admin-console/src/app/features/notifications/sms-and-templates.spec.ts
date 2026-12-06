import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { buttonByText, element, query } from '../../core/testing/dom';
import { aPage, anSms, aTemplate } from '../../core/testing/test-data';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { messageParts, SmsInbox } from './sms-inbox';
import { TemplatesEditor } from './templates-editor';

const BASE = '/api/v1/admin/notifications';

describe('Notification sub-pages', () => {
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
  });

  afterEach(() => http.verify());

  describe('SmsInbox', () => {
    it('lists the mock SMS messages as plain text', () => {
      const fixture = TestBed.createComponent(SmsInbox);
      fixture.detectChanges();
      const request = http.expectOne((r) => r.url === `${BASE}/sms-inbox`);
      expect(request.request.params.get('page')).toBe('0');
      request.flush(
        aPage([anSms(), anSms({ id: 'sms-2', message: '<b>not bold</b>' })]),
      );
      fixture.detectChanges();

      const items = element(fixture).querySelectorAll('.sms');
      expect(items.length).toBe(2);
      expect(items[0].textContent).toContain('To 07X XXX 4567');
      expect(items[1].querySelector('.sms__message')?.textContent).toBe('<b>not bold</b>');
      expect(items[1].querySelector('b')).toBeNull();
      expect(items[0].querySelector('time')?.textContent).toMatch(/^14 Nov 2026, /);
    });

    it('shows web addresses without the server name and says when the inbox is empty', () => {
      expect(messageParts('Track it here: http://localhost:4200/track/SD1 now')).toEqual([
        { text: 'Track it here: ', link: false },
        { text: '/track/SD1', link: true },
        { text: ' now', link: false },
      ]);

      const fixture = TestBed.createComponent(SmsInbox);
      fixture.detectChanges();
      http.expectOne((r) => r.url === `${BASE}/sms-inbox`).flush(aPage([]));
      fixture.detectChanges();
      expect(element(fixture).textContent).toContain('No text messages yet');
    });
  });

  describe('TemplatesEditor', () => {
    const valid = 'Hello {{recipientName}}, parcel {{trackingNo}} is on its way.';

    function openEditor(templates = [aTemplate(), aTemplate({ id: 't-2', channel: 'SMS', subject: null })]) {
      const fixture = TestBed.createComponent(TemplatesEditor);
      fixture.detectChanges();
      http.expectOne(`${BASE}/templates`).flush(templates);
      fixture.detectChanges();
      buttonByText(fixture, 'Edit').click();
      fixture.detectChanges();
      return fixture;
    }

    function setBody(fixture: ReturnType<typeof openEditor>, value: string) {
      const body = query<HTMLTextAreaElement>(fixture, '#template-body');
      body.value = value;
      body.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('lists the templates in words with a short description', () => {
      const fixture = TestBed.createComponent(TemplatesEditor);
      fixture.detectChanges();
      http.expectOne(`${BASE}/templates`).flush([aTemplate(), aTemplate({ id: 't-2', channel: 'SMS', subject: null })]);
      fixture.detectChanges();

      const rows = element(fixture).querySelectorAll('tbody tr');
      expect(rows.length).toBe(2);
      expect(rows[0].textContent).toContain('Out for delivery');
      expect(rows[0].textContent).toContain('Sent on the morning the parcel goes out with a rider.');
      expect(element(fixture).querySelector('tbody')?.textContent).toContain('Text message');
      expect(element(fixture).querySelector('tbody')?.textContent).not.toContain('parcel.status');
    });

    it('names the placeholders that are wrong or missing and does not save until they are fixed', () => {
      const fixture = openEditor();

      const dialog = query<HTMLDialogElement>(fixture, 'dialog');
      expect(dialog.open).toBeTrue();
      expect(query<HTMLTextAreaElement>(fixture, '#template-body').value).toBe(aTemplate().body);
      const errors = query(fixture, '#template-body-error').textContent ?? '';
      expect(errors).toContain('{{customerName}} is not filled in for this message.');
      expect(errors).toContain('{{trackingNumber}} is not filled in for this message.');
      expect(errors).toContain('Add {{trackingNo}} so the person knows which parcel this is about.');

      buttonByText(fixture, 'Save template').click();
      http.expectNone(`${BASE}/templates/t-1`);
    });

    it('lists the allowed placeholders as chips that copy themselves', async () => {
      const writeText = jasmine.createSpy('writeText').and.returnValue(Promise.resolve());
      spyOnProperty(Navigator.prototype, 'clipboard', 'get').and.returnValue({ writeText } as unknown as Clipboard);
      const fixture = openEditor();

      const chips = Array.from(element(fixture).querySelectorAll<HTMLButtonElement>('.tpl-chip'));
      expect(chips.map((c) => c.querySelector('.tpl-chip__token')?.textContent)).toEqual([
        '{{recipientName}}',
        '{{trackingNo}}',
        '{{trackingLink}}',
      ]);
      expect(chips[1].textContent).toContain('Tracking number');
      chips[1].click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(writeText).toHaveBeenCalledWith('{{trackingNo}}');
      expect(element(fixture).textContent).toContain('{{trackingNo}} copied.');
    });

    it('previews the message with example values as it is typed', () => {
      const fixture = openEditor();

      setBody(fixture, valid);
      expect(query(fixture, '.tpl-mail__body').textContent).toBe(
        'Hello Nimali Perera, parcel SD2612051A2B3 is on its way.',
      );
      // Unknown placeholders stay as written, so the mistake is visible in the preview too.
      expect(query(fixture, '.tpl-mail__subject').textContent).toBe('Your parcel {{trackingNumber}} is on its way');
    });

    it('edits a template in a dialog and saves it with PUT', () => {
      const fixture = openEditor();
      const dialog = query<HTMLDialogElement>(fixture, 'dialog');

      setBody(fixture, valid);
      const subject = query<HTMLInputElement>(fixture, '#template-subject');
      subject.value = 'Out for delivery';
      subject.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(query(fixture, '#template-body-error').textContent?.trim()).toBe('');
      expect(buttonByText(fixture, 'Discard changes')).toBeTruthy();
      buttonByText(fixture, 'Save template').click();

      const request = http.expectOne(`${BASE}/templates/t-1`);
      expect(request.request.method).toBe('PUT');
      expect(request.request.body).toEqual({
        subject: 'Out for delivery',
        body: valid,
        active: true,
      });
      request.flush(aTemplate({ subject: 'Out for delivery', body: valid }));
      fixture.detectChanges();

      expect(dialog.open).toBeFalse();
      expect(toasts.success).toHaveBeenCalledWith('Out for delivery email saved.');
      expect(element(fixture).querySelector('tbody tr')?.textContent).toContain('Out for delivery');
    });

    it('asks for a subject on an email template', () => {
      const fixture = openEditor();
      setBody(fixture, valid);
      const subject = query<HTMLInputElement>(fixture, '#template-subject');
      subject.value = ' ';
      subject.dispatchEvent(new Event('input'));
      buttonByText(fixture, 'Save template').click();
      fixture.detectChanges();

      http.expectNone(`${BASE}/templates/t-1`);
      expect(query(fixture, '#template-subject-error').textContent).toContain('Write a subject line');
    });

    it('sends a null subject for an SMS template without one', () => {
      const fixture = TestBed.createComponent(TemplatesEditor);
      fixture.detectChanges();
      http
        .expectOne(`${BASE}/templates`)
        .flush([aTemplate({ channel: 'SMS', subject: null, body: 'Parcel {{trackingNo}} is out for delivery.' })]);
      fixture.detectChanges();

      buttonByText(fixture, 'Edit').click();
      fixture.detectChanges();
      expect(element(fixture).querySelector('#template-subject')).toBeNull();
      expect(query(fixture, '.tpl-sms__bubble').textContent).toBe('Parcel SD2612051A2B3 is out for delivery.');
      expect(element(fixture).textContent).toContain('sent as 1 message');
      buttonByText(fixture, 'Save template').click();

      const request = http.expectOne(`${BASE}/templates/t-1`);
      expect(request.request.body.subject).toBeNull();
      request.flush(aTemplate({ channel: 'SMS', subject: null, body: 'Parcel {{trackingNo}} is out for delivery.' }));
    });
  });
});
