import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Inline loading indicator (shared `.spinner`) with a visible, screen-reader-announced label. */
@Component({
  selector: 'app-spinner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="loading" role="status">
      <span class="spinner" aria-hidden="true"></span>
      <span>{{ label() }}</span>
    </span>
  `,
  styles: `
    .loading {
      display: inline-flex;
      align-items: center;
      gap: var(--space-3);
      padding-block: var(--space-4);
      color: var(--color-text-muted);
      font-size: var(--text-sm);
    }

    .spinner {
      color: var(--sd-red);
    }
  `,
})
export class Spinner {
  readonly label = input('Loading');
}
