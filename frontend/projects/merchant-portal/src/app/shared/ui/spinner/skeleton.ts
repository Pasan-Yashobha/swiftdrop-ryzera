import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Placeholder lines (shared `.skeleton` shimmer) shown while content loads. Announces `label` once. */
@Component({
  selector: 'app-skeleton',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="skeleton-block" role="status">
      <span class="visually-hidden">{{ label() }}</span>
      @for (line of lineItems(); track line) {
        <span class="skeleton skeleton__line" aria-hidden="true"></span>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .skeleton-block {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    .skeleton__line {
      height: 1rem;
    }
    .skeleton__line:first-of-type {
      width: 45%;
      height: 1.5rem;
    }
    .skeleton__line:last-child {
      width: 60%;
    }
  `,
})
export class Skeleton {
  readonly lines = input(3);
  readonly label = input('Loading');

  protected readonly lineItems = computed(() =>
    Array.from({ length: this.lines() }, (_, index) => index),
  );
}
