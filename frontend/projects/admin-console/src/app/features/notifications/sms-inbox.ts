import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { NotificationAdminApi } from '../../core/api/notification-admin.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { SmsInboxMessage } from '../../core/models/notification.model';
import { PageResponse } from '../../core/models/page.model';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Icon } from '../../shared/ui/icon/icon';
import { Pagination } from '../../shared/ui/pagination/pagination';
import { formatDateTime, plural } from '../../shared/util/format';

export const SMS_PAGE_SIZE = 20;

export interface MessagePart {
  text: string;
  link: boolean;
}

const URL_PATTERN = /\bhttps?:\/\/[^\s]+/gi;

/**
 * A message split into plain text and web addresses. Addresses keep only their path (`/track/SD123`): the server
 * name in a test message says nothing to staff and differs between environments.
 */
export function messageParts(message: string): MessagePart[] {
  const parts: MessagePart[] = [];
  let last = 0;
  for (const match of message.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) {
      parts.push({ text: message.slice(last, start), link: false });
    }
    let path: string;
    try {
      const url = new URL(match[0]);
      path = `${url.pathname}${url.search}` || '/';
    } catch {
      path = match[0];
    }
    parts.push({ text: path, link: true });
    last = start + match[0].length;
  }
  if (last < message.length) {
    parts.push({ text: message.slice(last), link: false });
  }
  return parts;
}

/** Text messages caught by the test SMS provider, newest first, shown like a phone's message list. */
@Component({
  selector: 'app-sms-inbox',
  imports: [Pagination, ErrorAlert, EmptyState, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../console-page.css', './notifications.css'],
  template: `
    <section class="stack note-view" aria-labelledby="sms-inbox-title">
      <div class="note-view__head">
        <div>
          <h2 id="sms-inbox-title" class="note-view__title">SMS inbox</h2>
          <p class="note-view__lead">
            Text messages caught by the test SMS provider, newest first. None of them reached a phone. Web addresses
            show only the part after the server name.
          </p>
        </div>
        <button
          type="button"
          class="btn btn-secondary"
          [disabled]="loading()"
          [attr.aria-busy]="loading() ? 'true' : null"
          (click)="load()"
        >
          @if (!loading()) {
            <app-icon name="refresh-cw" />
          }
          {{ loading() ? 'Refreshing' : 'Refresh' }}
        </button>
      </div>

      <app-error-alert heading="We could not load the inbox" [error]="error()" [retryable]="true" (retry)="load()" />

      @if (result(); as page) {
        @if (page.content.length === 0) {
          <app-empty-state
            icon="message-square"
            heading="No text messages yet"
            message="Text messages appear here when a parcel goes out for delivery, is delivered or a drop-off fails."
          />
        } @else {
          <p class="list-note" aria-live="polite">{{ countLabel() }}</p>
          <ol class="sms-list" [attr.aria-busy]="loading() ? 'true' : null">
            @for (sms of messages(); track sms.id) {
              <li class="sms">
                <span class="sms__avatar" aria-hidden="true"><app-icon name="smartphone" /></span>
                <div class="sms__content">
                  <p class="sms__meta">
                    <span class="sms__to">To {{ sms.to }}</span>
                    <time class="sms__time" [attr.datetime]="sms.receivedAt">{{ sms.when }}</time>
                  </p>
                  <p class="sms__message">@for (part of sms.parts; track $index) {<span [class.sms__link]="part.link">{{ part.text }}</span>}</p>
                </div>
              </li>
            }
          </ol>
          <app-pagination class="list-foot" [info]="page" (pageChange)="goToPage($event)" />
        }
      } @else if (loading()) {
        <ol class="sms-list" aria-hidden="true">
          @for (i of [1, 2, 3, 4]; track i) {
            <li class="sms">
              <span class="sms__avatar"></span>
              <div class="sms__content"><span class="skeleton sms__skeleton"></span><span class="skeleton"></span></div>
            </li>
          }
        </ol>
        <span class="visually-hidden" role="status">Loading the inbox</span>
      }
    </section>
  `,
})
export class SmsInbox {
  protected readonly result = signal<PageResponse<SmsInboxMessage> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);
  protected readonly messages = computed(() =>
    (this.result()?.content ?? []).map((sms) => ({
      ...sms,
      when: formatDateTime(sms.receivedAt),
      parts: messageParts(sms.message),
    })),
  );
  protected readonly countLabel = computed(() => plural(this.result()?.totalElements ?? 0, 'text message'));

  private readonly api = inject(NotificationAdminApi);
  private pageIndex = 0;
  private request: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
    this.load();
  }

  protected goToPage(page: number): void {
    this.pageIndex = page;
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api.smsInbox(this.pageIndex, SMS_PAGE_SIZE).subscribe({
      next: (page) => {
        this.result.set(page);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }
}
