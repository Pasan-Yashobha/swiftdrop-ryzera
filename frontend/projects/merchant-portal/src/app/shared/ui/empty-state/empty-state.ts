import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from '../icon/icon';

/**
 * Placeholder for a list or page with nothing to show: icon, one line, one action. Project the call-to-action
 * button inside the tag. Built on the shared `.empty` block, so it reads on white and on paper.
 */
@Component({
  selector: 'app-empty-state',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty">
      <app-icon [name]="icon()" size="lg" />
      <h2 class="empty__title">{{ heading() }}</h2>
      @if (message()) {
        <p>{{ message() }}</p>
      }
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .empty {
      color: var(--sd-ink);
    }
    .empty__title {
      margin: 0;
      font-size: var(--text-xl);
      font-weight: 500;
      letter-spacing: var(--tracking-tight);
    }
    .empty p {
      margin: 0;
    }
    app-icon {
      color: var(--sd-muted-2);
    }
  `,
})
export class EmptyState {
  readonly heading = input.required<string>();
  readonly message = input<string>();
  /** Icon name from the shared sprite. */
  readonly icon = input('package-open');
}
