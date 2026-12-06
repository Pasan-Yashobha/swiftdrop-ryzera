import { afterNextRender, Injector } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { AppError } from '../../core/http/app-error';

/**
 * Puts the server's per-field validation messages on the matching controls (shown by app-form-field as a
 * `server` error) and returns how many it placed.
 */
export function applyServerErrors(form: FormGroup, error: AppError): number {
  let placed = 0;
  for (const detail of error.details) {
    const control = form.get(detail.field);
    if (control && detail.message) {
      control.setErrors({ ...(control.errors ?? {}), server: detail.message });
      control.markAsTouched();
      placed++;
    }
  }
  return placed;
}

/**
 * After the next render, moves focus to the first invalid control inside `root`, or else to the form's alert
 * (an element marked `data-form-alert` with tabindex="-1").
 */
export function focusFirstProblem(root: HTMLElement | null | undefined, injector: Injector): void {
  afterNextRender(
    {
      read: () => {
        const target =
          root?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
          root?.querySelector<HTMLElement>('[data-form-alert]');
        target?.focus();
      },
    },
    { injector },
  );
}
