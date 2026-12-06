import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import { NotificationAdminApi } from '../../core/api/notification-admin.api';
import { AppError, toAppError } from '../../core/http/app-error';
import { NotificationTemplate } from '../../core/models/notification.model';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorAlert } from '../../shared/ui/error-alert/error-alert';
import { Icon } from '../../shared/ui/icon/icon';
import { TableSkeleton } from '../../shared/ui/skeleton/table-skeleton';
import { TechnicalDetails, TechnicalItem } from '../../shared/ui/technical-details/technical-details';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { formatDateTime } from '../../shared/util/format';
import { templatePlaceholders } from '../../shared/util/template-placeholders';
import {
  channelLabel,
  eventDescription,
  eventLabel,
  fillSample,
  PlaceholderInfo,
  placeholderProblems,
  placeholdersFor,
  token,
} from './notification-labels';

/** Length of one text message; longer ones are sent in parts. */
export const SMS_PART_LENGTH = 160;

/**
 * Lists the message templates and edits one at a time in a dialog: labelled fields, the placeholders that may be
 * used (copyable), a live preview with example values and checks that name a wrong or missing placeholder.
 * Template text is plain text and is only ever rendered as text.
 */
@Component({
  selector: 'app-templates-editor',
  imports: [ReactiveFormsModule, ErrorAlert, EmptyState, Icon, TableSkeleton, TechnicalDetails],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './templates-editor.html',
  styleUrls: ['../console-page.css', '../../shared/ui/dialog.css', './notifications.css'],
})
export class TemplatesEditor {
  protected readonly eventLabel = eventLabel;
  protected readonly eventDescription = eventDescription;
  protected readonly channelLabel = channelLabel;
  protected readonly dateTime = formatDateTime;
  protected readonly token = token;
  /** Example placeholders for the field hints, written with code so the braces stay text. */
  protected readonly subjectExample = `e.g. Parcel ${token('trackingNo')} is on its way`;
  protected readonly bodyExample = `e.g. Hi ${token('recipientName')}, your parcel ${token('trackingNo')} is out for delivery.`;

  protected readonly templates = signal<NotificationTemplate[] | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AppError | null>(null);

  protected readonly editing = signal<NotificationTemplate | null>(null);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<AppError | null>(null);
  protected readonly submitted = signal(false);
  protected readonly copied = signal<string | null>(null);
  protected readonly announcement = signal('');

  protected readonly form = new FormGroup({
    subject: new FormControl('', { nonNullable: true }),
    body: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    active: new FormControl(true, { nonNullable: true }),
  });

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  private readonly subjectValue = computed(() => this.value().subject ?? '');
  private readonly bodyValue = computed(() => this.value().body ?? '');

  /** Placeholders used in the text, in order of first use. */
  protected readonly placeholders = computed(() => templatePlaceholders(`${this.subjectValue()}\n${this.bodyValue()}`));
  /** Placeholders that may be used: the event's list, or the ones already in the text for an unknown event. */
  protected readonly available = computed<PlaceholderInfo[]>(() => {
    const template = this.editing();
    if (!template) {
      return [];
    }
    return (
      placeholdersFor(template.eventType) ??
      templatePlaceholders(template.body).map((name) => ({ name, meaning: '', sample: '' }))
    );
  });
  protected readonly bodyMissing = computed(() => this.bodyValue().trim() === '');
  protected readonly subjectMissing = computed(() => {
    const template = this.editing();
    return !!template && template.channel === 'EMAIL' && this.subjectValue().trim() === '';
  });
  protected readonly problems = computed(() => {
    const template = this.editing();
    return template ? placeholderProblems(template.eventType, this.subjectValue(), this.bodyValue()) : [];
  });
  protected readonly previewSubject = computed(() => fillSample(this.subjectValue()));
  protected readonly previewBody = computed(() => fillSample(this.bodyValue()));
  protected readonly smsLength = computed(() => this.previewBody().length);
  protected readonly smsParts = computed(() => Math.max(1, Math.ceil(this.smsLength() / SMS_PART_LENGTH)));
  protected readonly technical = computed<TechnicalItem[]>(() => {
    const template = this.editing();
    return template ? [{ label: 'Template reference', value: template.id }] : [];
  });
  protected readonly dialogTitle = computed(() => {
    const template = this.editing();
    return template ? `${eventLabel(template.eventType)} ${channelLabel(template.channel).toLowerCase()}` : '';
  });

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly api = inject(NotificationAdminApi);
  private readonly toasts = inject(ToastService);
  private request: Subscription | null = null;
  private returnFocusTo: HTMLElement | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api.templates().subscribe({
      next: (templates) => {
        this.templates.set(
          [...templates].sort(
            (a, b) => eventLabel(a.eventType).localeCompare(eventLabel(b.eventType)) || a.channel.localeCompare(b.channel),
          ),
        );
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(toAppError(error));
        this.loading.set(false);
      },
    });
  }

  /** Subject only matters for e-mail; SMS templates without one do not show the field. */
  protected hasSubject(template: NotificationTemplate): boolean {
    return template.channel === 'EMAIL' || template.subject !== null;
  }

  protected edit(template: NotificationTemplate, trigger: HTMLElement): void {
    this.returnFocusTo = trigger;
    this.editing.set(template);
    this.saveError.set(null);
    this.submitted.set(false);
    this.copied.set(null);
    this.announcement.set('');
    this.form.reset({
      subject: template.subject ?? '',
      body: template.body,
      active: template.active,
    });
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  protected cancel(): void {
    this.dialog().nativeElement.close();
  }

  /** Fires for every way the dialog closes, including Escape. Unsaved changes are dropped. */
  protected onClosed(): void {
    this.editing.set(null);
    this.returnFocusTo?.focus();
    this.returnFocusTo = null;
  }

  protected copy(name: string): void {
    const text = token(name);
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clipboard) {
      this.announcement.set(`Copying is not available in this browser. Type ${text} instead.`);
      return;
    }
    clipboard.writeText(text).then(
      () => {
        this.copied.set(name);
        this.announcement.set(`${text} copied. Paste it where the value should appear.`);
      },
      () => this.announcement.set(`Copying is not available in this browser. Type ${text} instead.`),
    );
  }

  protected save(): void {
    const template = this.editing();
    if (!template || this.saving()) {
      return;
    }
    this.submitted.set(true);
    if (this.form.invalid || this.subjectMissing() || this.problems().length > 0) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const subject = this.hasSubject(template) ? value.subject.trim() || null : null;
    this.saving.set(true);
    this.saveError.set(null);
    this.api
      .updateTemplate(template.id, { subject, body: value.body, active: value.active })
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.templates.update((list) =>
            (list ?? []).map((item) => (item.id === updated.id ? updated : item)),
          );
          this.toasts.success(
            `${eventLabel(updated.eventType)} ${channelLabel(updated.channel).toLowerCase()} saved.`,
          );
          this.dialog().nativeElement.close();
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.saveError.set(toAppError(error));
        },
      });
  }
}
