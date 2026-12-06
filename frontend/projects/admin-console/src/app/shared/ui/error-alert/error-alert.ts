import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { AppError } from '../../../core/http/app-error';
import { TechnicalDetails } from '../technical-details/technical-details';

/**
 * Error banner for an AppError (shared `.alert--danger`): an optional heading, the safe message, the per-field
 * messages when asked, a "Try again" button when the action can be repeated, and the support reference (shortened,
 * inside a closed `Technical details` disclosure). Renders nothing while `error` is null.
 */
@Component({
  selector: 'app-error-alert',
  imports: [TechnicalDetails],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error(); as e) {
      <div class="alert alert--danger" role="alert">
        <svg class="icon alert__icon" aria-hidden="true"><use href="img/icons.svg#circle-alert" /></svg>
        <div class="alert__body">
          @if (heading()) {
            <strong>{{ heading() }}</strong>
          }
          <p>{{ e.message }}</p>
          @if (showDetails() && e.details.length > 0) {
            <ul class="alert__list">
              @for (detail of e.details; track $index) {
                <li>{{ detail.message }}</li>
              }
            </ul>
          }
          @if (retryable()) {
            <div class="alert__actions">
              <button type="button" class="btn btn-secondary btn-sm" (click)="retry.emit()">
                <svg class="icon" aria-hidden="true"><use href="img/icons.svg#refresh-cw" /></svg>
                Try again
              </button>
            </div>
          }
          @if (e.correlationId) {
            <app-technical-details
              class="alert__tech"
              [items]="[{ label: 'Support reference', value: e.correlationId }]"
              intro="Quote this reference if you contact support about this error."
            />
          }
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .alert__icon {
      margin-top: 0.1rem;
    }

    .alert__body {
      display: grid;
      flex: 1;
      gap: var(--space-2);
      min-width: 0;
    }

    .alert__list {
      margin: 0;
    }

    .alert__actions .btn {
      min-height: 2.75rem;
    }

    .alert__tech {
      color: var(--color-text);
    }
  `,
})
export class ErrorAlert {
  readonly error = input<AppError | null>(null);
  /** Optional bold first line, for example "We could not load the accounts". */
  readonly heading = input<string>();
  /** Lists the per-field validation details under the message. */
  readonly showDetails = input(false);
  /** Shows a "Try again" button that emits `retry`. */
  readonly retryable = input(false);
  readonly retry = output<void>();
}
