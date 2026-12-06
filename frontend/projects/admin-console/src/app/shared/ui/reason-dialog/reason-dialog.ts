import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { notBlank } from '../../forms/validators';

export interface ReasonOptions {
  title: string;
  message: string;
  /** Label of the text box, for example "Reason for rejecting". */
  label: string;
  confirmLabel: string;
  /** Longest reason the API accepts. Defaults to 500. */
  maxLength?: number;
  /** Example text shown in the empty box. */
  placeholder?: string;
  /** Who reads the reason or why it is asked, shown under the box before the length rule. */
  hint?: string;
}

const DEFAULT_MAX_LENGTH = 500;
const DEFAULT_PLACEHOLDER = 'e.g. The business registration number could not be verified.';

let nextDialogId = 0;

/**
 * Modal that asks for a written reason before a decision (reject or suspend a merchant). Built like
 * <app-confirm-dialog>: keep one in the template and `const reason = await dialog.ask({...})`, which is the
 * trimmed reason, or null when the admin cancels or presses Escape.
 */
@Component({
  selector: 'app-reason-dialog',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      class="dialog dialog--sections"
      [attr.aria-labelledby]="titleId"
      (close)="onClosed()"
    >
      @if (options(); as o) {
        <form class="reason" (submit)="onSubmit($event)" novalidate>
          <div class="dialog__head">
            <h2 [id]="titleId">{{ o.title }}</h2>
          </div>
          <div class="dialog__body">
            <p class="dialog__message">{{ o.message }}</p>
            <div class="field">
              <label class="field__label" [for]="reasonId">
                {{ o.label }}
                <span class="field__req" aria-hidden="true">*</span
                ><span class="visually-hidden">(required)</span>
              </label>
              <textarea
                #reason
                class="input"
                [id]="reasonId"
                rows="4"
                required
                [formControl]="reasonControl"
                [attr.placeholder]="o.placeholder ?? defaultPlaceholder"
                [attr.maxlength]="maxLength()"
                [attr.aria-invalid]="showError() ? 'true' : null"
                [attr.aria-describedby]="showError() ? hintId + ' ' + errorId : hintId"
              ></textarea>
              <p class="field__hint" [id]="hintId">
                @if (o.hint) {
                  {{ o.hint }}
                }
                Up to {{ maxLength() }} characters.
              </p>
              @if (showError()) {
                <p class="field__error" [id]="errorId">{{ o.label }} is required.</p>
              }
            </div>
          </div>
          <div class="dialog__foot">
            <button type="button" class="btn btn-ghost" (click)="answer(null)">Cancel</button>
            <button type="submit" class="btn btn-danger">{{ o.confirmLabel }}</button>
          </div>
        </form>
      }
    </dialog>
  `,
  styleUrl: '../dialog.css',
  styles: `
    .reason {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
  `,
})
export class ReasonDialog {
  protected readonly titleId = `reason-dialog-title-${nextDialogId}`;
  protected readonly reasonId = `reason-dialog-reason-${nextDialogId}`;
  protected readonly hintId = `reason-dialog-hint-${nextDialogId}`;
  protected readonly errorId = `reason-dialog-error-${nextDialogId++}`;
  protected readonly defaultPlaceholder = DEFAULT_PLACEHOLDER;
  protected readonly options = signal<ReasonOptions | null>(null);
  protected readonly showError = signal(false);
  protected readonly maxLength = signal(DEFAULT_MAX_LENGTH);
  protected readonly reasonControl = new FormControl('', {
    nonNullable: true,
    validators: [notBlank, Validators.maxLength(DEFAULT_MAX_LENGTH)],
  });

  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly reasonBox = viewChild<ElementRef<HTMLTextAreaElement>>('reason');
  private resolver: ((reason: string | null) => void) | null = null;

  /** Opens the dialog. Resolves with the trimmed reason, or null on cancel or Escape. Asking again cancels the open question. */
  ask(options: ReasonOptions): Promise<string | null> {
    this.settle(null);
    this.options.set(options);
    this.showError.set(false);
    this.maxLength.set(options.maxLength ?? DEFAULT_MAX_LENGTH);
    this.reasonControl.setValidators([notBlank, Validators.maxLength(this.maxLength())]);
    this.reasonControl.reset('');
    // Render the content first so the text box exists and can take focus.
    this.changeDetector.detectChanges();
    return new Promise<string | null>((resolve) => {
      this.resolver = resolve;
      const dialog = this.dialog().nativeElement;
      if (!dialog.open) {
        dialog.showModal();
      }
      this.reasonBox()?.nativeElement.focus();
    });
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.submit();
  }

  protected submit(): void {
    if (this.reasonControl.invalid) {
      this.showError.set(true);
      this.reasonBox()?.nativeElement.focus();
      return;
    }
    this.answer(this.reasonControl.value.trim());
  }

  protected answer(reason: string | null): void {
    this.settle(reason);
    this.dialog().nativeElement.close();
  }

  /** Fires for every way the dialog can close, including Escape. */
  protected onClosed(): void {
    if (this.dialog().nativeElement.open) {
      return; // A stale close event: the dialog was already reopened for the next question.
    }
    this.settle(null);
    this.options.set(null);
  }

  private settle(reason: string | null): void {
    this.resolver?.(reason);
    this.resolver = null;
  }
}
