import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { AppError } from '../../../core/http/app-error';
import { fieldLabel } from '../../util/present';
import { CopyButton } from '../copy-button/copy-button';

/**
 * Error banner for an AppError: the safe message, the field problems on request, an optional retry button and,
 * when the server sent one, the support reference inside a closed "Technical details" disclosure (8 characters
 * on screen, the full value on the copy button). Renders nothing while `error` is null.
 */
@Component({
  selector: 'app-error-alert',
  imports: [CopyButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error(); as e) {
      <div class="alert alert--danger" role="alert" tabindex="-1">
        <div class="error-alert__body">
          <p class="error-alert__message">{{ e.message }}</p>
          @if (showDetails() && e.details.length > 0) {
            <ul class="error-alert__list">
              @for (detail of e.details; track $index) {
                <li>{{ label(detail.field) }}: {{ detail.message }}</li>
              }
            </ul>
          }
          @if (retryable()) {
            <div>
              <button type="button" class="btn btn-secondary btn-sm" (click)="retry.emit()">
                Try again
              </button>
            </div>
          }
          @if (e.correlationId) {
            <details class="error-alert__tech">
              <summary>Technical details</summary>
              <p class="error-alert__ref">
                Support reference <span class="ref">{{ e.correlationId.slice(0, 8) }}</span>
                <app-copy-button [value]="e.correlationId" label="Copy reference" />
              </p>
            </details>
          }
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    :host:empty {
      display: none;
    }
    .alert:focus {
      outline: none;
    }
    .error-alert__body {
      display: grid;
      gap: var(--space-3);
      min-width: 0;
    }
    .error-alert__message,
    .error-alert__ref {
      margin: 0;
    }
    .error-alert__list {
      margin: 0;
      padding-left: 1.1rem;
    }
    .error-alert__tech summary {
      cursor: pointer;
      font-weight: 500;
    }
    .error-alert__ref {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      margin-top: var(--space-2);
    }
  `,
})
export class ErrorAlert {
  readonly error = input<AppError | null>(null);
  /** Lists the per-field validation details under the message. */
  readonly showDetails = input(false);
  /** Shows a "Try again" button that emits `retry`. */
  readonly retryable = input(false);
  readonly retry = output<void>();

  protected label(field: string): string {
    return fieldLabel(field);
  }
}
