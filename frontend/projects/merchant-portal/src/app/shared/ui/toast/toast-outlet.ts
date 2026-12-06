import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from './toast.service';

/**
 * Renders the active toasts inside a polite live region so screen readers announce them. Ink panels with a
 * tone bar on the left and a word for the outcome, so the meaning never rests on colour alone.
 */
@Component({
  selector: 'app-toast-outlet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toast-region" role="region" aria-label="Notifications" aria-live="polite">
      @for (toast of toasts.toasts(); track toast.id) {
        <div [class]="'toast toast--' + toast.kind">
          <span class="toast__mark" aria-hidden="true">{{ marks[toast.kind] }}</span>
          <p>{{ toast.message }}</p>
          <button
            type="button"
            class="toast__close"
            aria-label="Dismiss notification"
            (click)="toasts.dismiss(toast.id)"
          >
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#x" /></svg>
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .toast-region {
      position: fixed;
      inset: auto var(--gutter) var(--space-4) var(--gutter);
      z-index: var(--z-toast);
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: var(--space-2);
      pointer-events: none;
    }
    .toast {
      --toast-tone: var(--sd-on-dark-muted);
      display: flex;
      align-items: center;
      gap: var(--space-3);
      width: min(26rem, 100%);
      padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
      border-left: 4px solid var(--toast-tone);
      background: var(--sd-ink);
      color: var(--sd-white);
      box-shadow: var(--shadow-lg);
      font-size: var(--text-sm);
      pointer-events: auto;
    }
    .toast--success {
      --toast-tone: var(--tone-success-bg);
    }
    .toast--error {
      --toast-tone: var(--sd-red);
    }
    .toast--info {
      --toast-tone: var(--tone-info-bg);
    }
    .toast p {
      flex: 1;
      margin: 0;
      padding-block: var(--space-2);
    }
    .toast__mark {
      flex: none;
      font-weight: 600;
    }
    .toast__close {
      display: inline-grid;
      place-items: center;
      width: 2.75rem;
      height: 2.75rem;
      flex: none;
      border: 0;
      background: none;
      color: inherit;
      cursor: pointer;
    }
    .toast__close:hover {
      background: var(--sd-ink-3);
    }
    .toast__close:focus-visible {
      outline-color: var(--sd-white);
      box-shadow: none;
    }
  `,
})
export class ToastOutlet {
  protected readonly toasts = inject(ToastService);
  protected readonly marks = { success: '✓', error: '!', info: 'i' } as const;
}
