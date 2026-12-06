import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { AssistantApi } from '../../core/api/assistant.api';
import { AuthService } from '../../core/auth/auth.service';
import { AppError } from '../../core/http/app-error';
import { ChatReply } from '../../core/models/assistant.model';
import { CHAT_COPY } from './chat-error';
import { ChatWidget, CUSTOMER_CHAT, MERCHANT_CHAT } from './chat-widget';

class FakeAssistantApi {
  replies: Subject<ChatReply>[] = [];
  sent: { message: string; conversationId: string | null }[] = [];
  forget = jasmine.createSpy('forget').and.returnValue(of(undefined));

  chat(message: string, conversationId: string | null): Subject<ChatReply> {
    this.sent.push({ message, conversationId });
    const reply = new Subject<ChatReply>();
    this.replies.push(reply);
    return reply;
  }

  answer(reply: Partial<ChatReply> = {}): void {
    const pending = this.replies[this.replies.length - 1];
    pending.next({ conversationId: 'c-1', reply: 'Your parcel is on its way.', toolCalls: [], ...reply });
    pending.complete();
  }

  fail(status: number): void {
    // The portal's error interceptor turns every HTTP failure into an AppError.
    this.replies[this.replies.length - 1].error(new AppError(status, 'SOME_CODE', 'raw server text', [], 'abc'));
  }
}

describe('ChatWidget (merchant portal)', () => {
  let fixture: ComponentFixture<ChatWidget>;
  let api: FakeAssistantApi;
  const role = signal<string | null>('MERCHANT');

  beforeEach(async () => {
    api = new FakeAssistantApi();
    role.set('MERCHANT');
    await TestBed.configureTestingModule({
      imports: [ChatWidget],
      providers: [
        { provide: AssistantApi, useValue: api },
        { provide: AuthService, useValue: { role } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ChatWidget);
    fixture.detectChanges();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => el().querySelector<T>(selector);
  const launcher = () => $<HTMLButtonElement>('#assistant-launcher')!;
  const panel = () => $('#assistant-panel')!;
  const composer = () => $<HTMLTextAreaElement>('#assistant-message')!;
  const sendButton = () => $<HTMLButtonElement>('#assistant-send')!;
  const bubbles = () => Array.from(el().querySelectorAll('.bubble:not(.bubble--typing) .bubble__text')).map((p) => p.textContent?.trim());
  const text = () => el().textContent?.replace(/\s+/g, ' ') ?? '';

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function openPanel(): Promise<void> {
    launcher().click();
    await render();
  }

  function typeIn(value: string): void {
    composer().value = value;
    composer().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function pressEnter(shiftKey = false): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Enter', shiftKey, cancelable: true });
    composer().dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  it('starts closed with a launcher that controls the panel', () => {
    expect(launcher().textContent).toContain('Ask SwiftDrop');
    expect(launcher().getAttribute('aria-expanded')).toBe('false');
    expect(launcher().getAttribute('aria-controls')).toBe('assistant-panel');
    expect(panel().hidden).toBeTrue();
  });

  it('opens a named non-modal dialog and moves focus to the composer', async () => {
    await openPanel();

    expect(panel().hidden).toBeFalse();
    expect(panel().getAttribute('role')).toBe('dialog');
    expect(panel().getAttribute('aria-modal')).toBe('false');
    expect($(`#${panel().getAttribute('aria-labelledby')}`)?.textContent).toBe('Ask SwiftDrop');
    expect(launcher().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(composer());
    expect($('label[for="assistant-message"]')?.textContent).toBe('Your question');
    expect($('[role="log"]')?.getAttribute('aria-live')).toBe('polite');
  });

  it('closes on Escape and returns focus to the launcher', async () => {
    await openPanel();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await render();

    expect(panel().hidden).toBeTrue();
    expect(launcher().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(launcher());
  });

  const chips = () => Array.from(el().querySelectorAll('.chat__suggestion')).map((b) => b.textContent?.trim());

  it('introduces its scope and offers the merchant suggestions', async () => {
    await openPanel();

    expect(text()).toContain('I can track a parcel and work out a delivery fee.');
    expect(text()).toContain('I only answer questions about SwiftDrop deliveries.');
    expect(text()).not.toContain('recent parcels');
    expect(chips()).toEqual([...MERCHANT_CHAT.suggestions]);
    expect(chips()).toEqual(['Track a parcel', 'How much to send 2 kg to Kandy?', 'How does delivery work?']);
    expect($('#assistant-new')).toBeNull();
  });

  it('offers a customer signed in to the portal the customer suggestions', async () => {
    role.set('CUSTOMER');
    await openPanel();

    expect(text()).toContain('I can track a parcel, work out a delivery fee and show your recent parcels.');
    expect(chips()).toEqual([...CUSTOMER_CHAT.suggestions]);
    expect(chips()).toContain('Show my recent parcels');
  });

  it('sends a suggestion when it is pressed', async () => {
    await openPanel();
    el().querySelectorAll<HTMLButtonElement>('.chat__suggestion')[1].click();
    fixture.detectChanges();

    expect(api.sent).toEqual([{ message: 'How much to send 2 kg to Kandy?', conversationId: null }]);
    expect(bubbles()).toEqual(['How much to send 2 kg to Kandy?']);
    expect($('.chat__intro')).toBeNull();
  });

  it('shows a typing indicator and a busy send button while waiting, then the reply', async () => {
    await openPanel();
    typeIn('Where is SD-1001?');
    pressEnter();

    expect($('.bubble--typing')).not.toBeNull();
    expect($('[role="log"] .bubble--typing')).not.toBeNull();
    expect(sendButton().disabled).toBeTrue();
    expect(sendButton().getAttribute('aria-busy')).toBe('true');
    expect(sendButton().textContent).toContain('Sending');
    expect(composer().value).toBe('');

    api.answer({
      reply: 'Your parcel is **Out for delivery**.\n- Rider: Nimal',
      toolCalls: [{ tool: 'track_parcel', arguments: { trackingNo: 'SD-1001' }, failed: false }],
    });
    await render();

    expect($('.bubble--typing')).toBeNull();
    expect(bubbles()).toEqual(['Where is SD-1001?', 'Your parcel is Out for delivery.\n• Rider: Nimal']);
    expect($('.bubble__note')?.textContent?.trim()).toBe('Checked live tracking');
    expect(text()).not.toContain('track_parcel');
    expect(sendButton().getAttribute('aria-busy')).toBeNull();
  });

  it('continues the same conversation', async () => {
    await openPanel();
    typeIn('How much to send 2 kg to Kandy?');
    pressEnter();
    api.answer({ conversationId: 'c-9' });
    typeIn('And to Galle?');
    pressEnter();

    expect(api.sent[1]).toEqual({ message: 'And to Galle?', conversationId: 'c-9' });
  });

  it('shows no lookup line when a lookup failed', async () => {
    await openPanel();
    typeIn('Show my recent parcels');
    pressEnter();
    api.answer({ toolCalls: [{ tool: 'get_history', arguments: {}, failed: true }] });
    await render();

    expect($('.bubble__note')).toBeNull();
  });

  it('keeps Shift+Enter for a new line and does not send it', async () => {
    await openPanel();
    typeIn('Line one');
    const event = pressEnter(true);

    expect(event.defaultPrevented).toBeFalse();
    expect(api.sent).toEqual([]);
  });

  it('disables Send while the box is empty or only spaces', async () => {
    await openPanel();
    expect(sendButton().disabled).toBeTrue();

    typeIn('   ');
    expect(sendButton().disabled).toBeTrue();
    pressEnter();
    expect(api.sent).toEqual([]);

    typeIn('Hello');
    expect(sendButton().disabled).toBeFalse();
  });

  it('limits the message to 1000 characters and counts down only near the limit', async () => {
    await openPanel();
    expect(composer().getAttribute('maxlength')).toBe('1000');

    typeIn('a'.repeat(899));
    expect($('#assistant-count')?.textContent?.trim()).toBe('');

    typeIn('a'.repeat(950));
    expect($('#assistant-count')?.textContent?.trim()).toBe('50 characters left');
    expect($('#assistant-count')?.getAttribute('aria-live')).toBe('polite');

    typeIn('a'.repeat(999));
    expect($('#assistant-count')?.textContent?.trim()).toBe('1 character left');
  });

  it('asks the person to slow down on 429 and resends the same message with Try again', async () => {
    await openPanel();
    typeIn('Where is my parcel?');
    pressEnter();
    api.fail(429);
    await render();

    const alert = $('[role="alert"]')!;
    expect(alert.textContent).toContain(CHAT_COPY.busy);
    expect(text()).not.toContain('429');
    expect(text()).not.toContain('raw server text');
    expect(bubbles()).toEqual(['Where is my parcel?']);

    const tryAgain = Array.from(alert.querySelectorAll('button')).find((b) => b.textContent?.includes('Try again'))!;
    tryAgain.click();
    fixture.detectChanges();

    expect(api.sent.length).toBe(2);
    expect(api.sent[1].message).toBe('Where is my parcel?');
    expect($('[role="alert"]')).toBeNull();
    expect(bubbles()).toEqual(['Where is my parcel?']);

    api.answer();
    await render();
    expect(bubbles()).toEqual(['Where is my parcel?', 'Your parcel is on its way.']);
  });

  it('says the assistant is unavailable on 503', async () => {
    await openPanel();
    typeIn('Where is my parcel?');
    pressEnter();
    api.fail(503);
    await render();

    expect($('[role="alert"]')?.textContent).toContain(CHAT_COPY.unavailable);
    expect(text()).not.toContain('503');
  });

  it('points at the connection when SwiftDrop cannot be reached', async () => {
    await openPanel();
    typeIn('Where is my parcel?');
    pressEnter();
    api.fail(0);
    await render();

    expect($('[role="alert"]')?.textContent).toContain(CHAT_COPY.offline);
  });

  it('shows nothing extra on 401 and puts the message back in the box', async () => {
    await openPanel();
    typeIn('Where is my parcel?');
    pressEnter();
    api.fail(401);
    await render();

    expect($('[role="alert"]')).toBeNull();
    expect(bubbles()).toEqual([]);
    expect(composer().value).toBe('Where is my parcel?');
  });

  it('shows an inline hint when the server says the message is too long', async () => {
    await openPanel();
    typeIn('A long question');
    pressEnter();
    api.fail(400);
    await render();

    expect($('[role="alert"]')).toBeNull();
    expect($('#assistant-too-long')?.textContent).toContain('Keep your question under 1,000 characters');
    expect(composer().getAttribute('aria-invalid')).toBe('true');
    expect(composer().value).toBe('A long question');
    expect(sendButton().disabled).toBeTrue();

    typeIn('A shorter question');
    expect($('#assistant-too-long')).toBeNull();
    expect(sendButton().disabled).toBeFalse();
  });

  it('starts a new chat: forgets the conversation, clears the thread and shows the intro', async () => {
    await openPanel();
    typeIn('Where is my parcel?');
    pressEnter();
    api.answer({ conversationId: 'c-7' });
    await render();

    $<HTMLButtonElement>('#assistant-new')!.click();
    await render();

    expect(api.forget).toHaveBeenCalledWith('c-7');
    expect(bubbles()).toEqual([]);
    expect($('.chat__intro')).not.toBeNull();
    expect(document.activeElement).toBe(composer());

    typeIn('Hello again');
    pressEnter();
    expect(api.sent[1].conversationId).toBeNull();
  });

  it('ignores a failure to forget the conversation', async () => {
    api.forget.and.returnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
    await openPanel();
    typeIn('Where is my parcel?');
    pressEnter();
    api.answer();
    await render();

    $<HTMLButtonElement>('#assistant-new')!.click();
    await render();

    expect($('[role="alert"]')).toBeNull();
    expect($('.chat__intro')).not.toBeNull();
  });

  it('scrolls the newest message into view', async () => {
    await openPanel();
    const scroller = $('.chat__body')!;
    scroller.style.flex = 'none';
    scroller.style.height = '4rem';
    for (let i = 0; i < 4; i++) {
      typeIn(`Question ${i}`);
      pressEnter();
      api.answer({ reply: 'An answer\nwith\nseveral\nlines' });
    }
    await render();

    expect(scroller.scrollTop + scroller.clientHeight).toBeGreaterThanOrEqual(scroller.scrollHeight - 1);
  });

  it('never renders a reply as HTML', async () => {
    await openPanel();
    typeIn('Hello');
    pressEnter();
    api.answer({ reply: '<img src=x onerror=alert(1)><b>bold</b>' });
    await render();

    expect(el().querySelector('.bubble img, .bubble b')).toBeNull();
    expect(bubbles()[1]).toContain('<b>bold</b>');
  });
});
