import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { AssistantApi } from '../../core/api/assistant.api';
import { AuthService } from '../../core/auth/auth.service';
import { ChatProblem, chatProblem } from './chat-error';
import { plainText } from './plain-text';
import { toolNote } from './tool-label';

/** The assistant refuses longer messages. */
export const MAX_MESSAGE_CHARS = 1000;

/** The remaining-characters counter appears once this few are left. */
export const COUNTER_FROM = 100;

export const SCOPE_LINE = 'I only answer questions about SwiftDrop deliveries.';

/** What the assistant offers a customer signed in to the portal. */
export const CUSTOMER_CHAT = {
  intro: `I can track a parcel, work out a delivery fee and show your recent parcels. ${SCOPE_LINE}`,
  suggestions: [
    'Where is my parcel?',
    'How much to send 2 kg to Kandy?',
    'Show my recent parcels',
    'How does delivery work?',
  ],
} as const;

/** Merchants cannot list a customer's history, so their intro and suggestions leave it out. */
export const MERCHANT_CHAT = {
  intro: `I can track a parcel and work out a delivery fee. ${SCOPE_LINE}`,
  suggestions: ['Track a parcel', 'How much to send 2 kg to Kandy?', 'How does delivery work?'],
} as const;

export interface ChatLine {
  id: number;
  from: 'user' | 'assistant';
  text: string;
  /** Where the answer came from ("Checked live tracking"); assistant lines only. */
  note: string | null;
}

/**
 * Floating delivery assistant: an "Ask SwiftDrop" launcher in the corner that opens a non-modal panel (a full
 * sheet on phones), for merchants and customers. The server keeps the conversation and calls the tools with the
 * person's own token; this
 * widget only keeps the conversation id it was given. Replies are rendered as text, never as HTML.
 */
@Component({
  selector: 'app-chat-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-widget.html',
  styleUrl: './chat-widget.css',
  host: { '(document:keydown.escape)': 'closeOnEscape()' },
})
export class ChatWidget {
  private readonly api = inject(AssistantApi);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly input = viewChild<ElementRef<HTMLTextAreaElement>>('input');
  private readonly launcher = viewChild<ElementRef<HTMLButtonElement>>('launcher');

  protected readonly maxChars = MAX_MESSAGE_CHARS;
  private readonly audience = computed(() =>
    this.auth.role() === 'CUSTOMER' ? CUSTOMER_CHAT : MERCHANT_CHAT,
  );
  protected readonly intro = computed(() => this.audience().intro);
  protected readonly suggestions = computed(() => this.audience().suggestions);

  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly lines = signal<ChatLine[]>([]);
  protected readonly draft = signal('');
  protected readonly problem = signal<ChatProblem | null>(null);

  protected readonly remaining = computed(() => this.maxChars - this.draft().length);
  protected readonly showCounter = computed(() => this.remaining() <= COUNTER_FROM);
  protected readonly tooLong = computed(
    () => this.problem()?.kind === 'too-long' || this.draft().trim().length > this.maxChars,
  );
  protected readonly notice = computed(() => {
    const problem = this.problem();
    return problem?.kind === 'notice' ? problem.message : '';
  });
  protected readonly canSend = computed(
    () => !this.busy() && this.draft().trim().length > 0 && !this.tooLong(),
  );

  private conversationId: string | null = null;
  private lastMessage: string | null = null;
  private nextId = 1;
  private pending: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pending?.unsubscribe());
  }

  protected toggle(): void {
    if (this.open()) {
      this.close();
    } else {
      this.open.set(true);
      this.focusComposer();
      this.scrollToEnd();
    }
  }

  protected closeOnEscape(): void {
    if (this.open()) {
      this.close();
    }
  }

  protected onInput(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement).value);
    if (this.problem()?.kind === 'too-long') {
      this.problem.set(null);
    }
  }

  /** Enter sends; Shift+Enter starts a new line. */
  protected onEnter(event: Event): void {
    const key = event as KeyboardEvent;
    if (key.shiftKey || key.isComposing) {
      return;
    }
    event.preventDefault();
    this.send(this.draft());
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.send(this.draft());
  }

  protected send(text: string): void {
    const message = text.trim();
    if (!message || this.busy() || message.length > this.maxChars) {
      return;
    }
    this.draft.set('');
    this.add({ from: 'user', text: message, note: null });
    this.ask(message);
  }

  /** Sends the last message again; it is still on screen, so no new line is added. */
  protected retry(): void {
    if (this.lastMessage && !this.busy()) {
      this.ask(this.lastMessage);
      this.focusComposer();
    }
  }

  /** Clears the screen and asks the server to forget the conversation. */
  protected newChat(): void {
    const id = this.conversationId;
    this.pending?.unsubscribe();
    this.pending = null;
    this.conversationId = null;
    this.lastMessage = null;
    this.busy.set(false);
    this.problem.set(null);
    this.lines.set([]);
    if (id) {
      // The server forgets idle conversations on its own, so a failure here needs no message.
      this.api.forget(id).subscribe({ error: () => undefined });
    }
    this.focusComposer();
  }

  private ask(message: string): void {
    this.lastMessage = message;
    this.problem.set(null);
    this.busy.set(true);
    this.scrollToEnd();
    this.pending = this.api.chat(message, this.conversationId).subscribe({
      next: (answer) => {
        this.conversationId = answer.conversationId;
        this.busy.set(false);
        this.add({ from: 'assistant', text: plainText(answer.reply), note: toolNote(answer.toolCalls) });
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const problem = chatProblem(error);
        if (problem.kind !== 'notice') {
          // The message goes back in the box so the person can shorten it or send it again once signed in.
          this.lines.update((all) => all.slice(0, -1));
          this.lastMessage = null;
          this.draft.set(message);
        }
        this.problem.set(problem);
        this.scrollToEnd();
      },
    });
  }

  private close(): void {
    this.open.set(false);
    afterNextRender(() => this.launcher()?.nativeElement.focus(), { injector: this.injector });
  }

  private focusComposer(): void {
    afterNextRender(() => this.input()?.nativeElement.focus(), { injector: this.injector });
  }

  private add(line: Omit<ChatLine, 'id'>): void {
    this.lines.update((all) => [...all, { ...line, id: this.nextId++ }]);
    this.scrollToEnd();
  }

  private scrollToEnd(): void {
    afterNextRender(
      () => {
        const element = this.scroller()?.nativeElement;
        if (element) {
          element.scrollTop = element.scrollHeight;
        }
      },
      { injector: this.injector },
    );
  }
}
