import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FieldControl, FormField } from '../../../shared/ui/form-field/form-field';

export const DEFAULT_GRACE_HOURS = 24;
export const MAX_GRACE_HOURS = 72;

let nextDialogId = 0;

/**
 * Asks how long the old key keeps working after a rotation. Keep one in the template and
 * `await dialog.ask('Shop backend')`: it resolves to the grace period in hours, or null when cancelled.
 */
@Component({
  selector: 'app-rotate-key-dialog',
  imports: [ReactiveFormsModule, FormField, FieldControl],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog class="dialog" [attr.aria-labelledby]="titleId" (close)="onClosed()">
      @if (keyLabel(); as label) {
        <form class="rotate" novalidate [formGroup]="form" (ngSubmit)="confirm()">
          <div class="dialog__head">
            <h2 [id]="titleId">Rotate "{{ label }}"?</h2>
          </div>
          <div class="dialog__body">
            <p class="dialog__message">
              We create a new key with the same name and environment and show it to you once. Your
              apps can keep using the old key for the grace period while you switch them over. After
              that, the old key stops working.
            </p>
            <app-form-field
              label="Grace period"
              hint="0 revokes the old key immediately. The maximum is 72 hours."
              [control]="form.controls.graceHours"
              [messages]="{
                required: 'Enter a number of hours between 0 and 72.',
                min: 'The grace period cannot be negative. Enter 0 to stop the old key now.',
                max: 'The grace period can be at most 72 hours.',
                pattern: 'Enter a whole number of hours, for example 24.',
              }"
            >
              <div class="input-group rotate__hours">
                <input
                  #hours
                  appFieldControl
                  class="input"
                  type="number"
                  inputmode="numeric"
                  min="0"
                  max="72"
                  step="1"
                  placeholder="e.g. 24"
                  formControlName="graceHours"
                />
                <span class="input-group__affix" aria-hidden="true">hours</span>
              </div>
            </app-form-field>
          </div>
          <div class="dialog__foot">
            <button type="button" class="btn btn-secondary" (click)="close()">Cancel</button>
            <button type="submit" class="btn btn-primary">Rotate key</button>
          </div>
        </form>
      }
    </dialog>
  `,
  styles: `
    .rotate {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .rotate__hours {
      max-width: 12rem;
    }
  `,
  styleUrl: '../../../shared/ui/dialog.css',
})
export class RotateKeyDialog {
  protected readonly titleId = `rotate-key-dialog-title-${nextDialogId++}`;
  protected readonly keyLabel = signal<string | null>(null);
  protected readonly form = new FormGroup({
    graceHours: new FormControl<number | null>(DEFAULT_GRACE_HOURS, {
      validators: [
        Validators.required,
        Validators.min(0),
        Validators.max(MAX_GRACE_HOURS),
        Validators.pattern(/^\d+$/),
      ],
    }),
  });

  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly hoursInput = viewChild<ElementRef<HTMLInputElement>>('hours');
  private resolver: ((hours: number | null) => void) | null = null;

  /** Opens the dialog for the key with this label. Asking again cancels the open question. */
  ask(label: string): Promise<number | null> {
    this.settle(null);
    this.form.reset({ graceHours: DEFAULT_GRACE_HOURS });
    this.keyLabel.set(label);
    // Render the form first so the input exists and can take focus.
    this.changeDetector.detectChanges();
    return new Promise<number | null>((resolve) => {
      this.resolver = resolve;
      const dialog = this.dialog().nativeElement;
      if (!dialog.open) {
        dialog.showModal();
      }
      this.hoursInput()?.nativeElement.focus();
    });
  }

  protected confirm(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.settle(this.form.controls.graceHours.value);
    this.dialog().nativeElement.close();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** Fires for every way the dialog can close, including Escape. */
  protected onClosed(): void {
    if (this.dialog().nativeElement.open) {
      return; // A stale close event: the dialog was already reopened for the next question.
    }
    this.settle(null);
    this.keyLabel.set(null);
  }

  private settle(hours: number | null): void {
    this.resolver?.(hours);
    this.resolver = null;
  }
}
