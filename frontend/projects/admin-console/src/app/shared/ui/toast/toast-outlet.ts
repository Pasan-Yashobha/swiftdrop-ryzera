import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from './toast.service';

/** Renders the active toasts inside a polite live region so screen readers announce them. */
@Component({
  selector: 'app-toast-outlet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toast-region" role="region" aria-label="Messages" aria-live="polite">
      @for (toast of toasts.toasts(); track toast.id) {
        <div [class]="'toast toast--' + toast.kind">
          <svg class="icon toast__icon" aria-hidden="true">
            @switch (toast.kind) {
              @case ('success') {
                <use href="img/icons.svg#circle-check" />
              }
              @case ('error') {
                <use href="img/icons.svg#circle-alert" />
              }
              @default {
                <use href="img/icons.svg#info" />
              }
            }
          </svg>
          <p class="toast__text">{{ toast.message }}</p>
          <button
            type="button"
            class="toast__close"
            aria-label="Dismiss message"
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
      inset: auto var(--gutter) var(--space-5) var(--gutter);
      z-index: var(--z-toast);
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: var(--space-2);
      pointer-events: none;
    }

    .toast {
      display: flex;
      align-items: flex-start;
      gap: var(--space-3);
      width: min(26rem, 100%);
      padding: var(--space-3) var(--space-2) var(--space-3) var(--space-4);
      border-left: 4px solid var(--toast-accent);
      background: var(--sd-ink);
      color: var(--sd-white);
      box-shadow: var(--shadow-lg);
      pointer-events: auto;
    }

    .toast--success {
      --toast-accent: var(--tone-success-bg);
    }

    .toast--error {
      --toast-accent: var(--sd-red);
    }

    .toast--info {
      --toast-accent: var(--tone-info-bg);
    }

    .toast__icon {
      margin-top: 0.15rem;
      color: var(--toast-accent);
    }

    .toast__text {
      flex: 1;
      padding-top: 0.1rem;
      font-size: var(--text-sm);
      line-height: 1.45;
    }

    .toast__close {
      display: inline-grid;
      place-items: center;
      width: 2.75rem;
      height: 2.75rem;
      margin: calc(var(--space-2) * -1) 0;
      border: 0;
      background: none;
      color: var(--sd-on-dark-muted);
    }

    .toast__close:hover {
      color: var(--sd-white);
    }

    .toast__close:focus-visible {
      outline-color: var(--sd-white);
      box-shadow: 0 0 0 4px var(--sd-ink);
    }
  `,
})
export class ToastOutlet {
  protected readonly toasts = inject(ToastService);
}
