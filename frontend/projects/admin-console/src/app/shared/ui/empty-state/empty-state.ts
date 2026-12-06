import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from '../icon/icon';

/**
 * Empty list: an icon, one line and (projected inside the tag) at most one button. Uses the shared `.empty` block.
 *
 *   <app-empty-state icon="users" heading="No accounts match" message="Try another name or role.">
 *     <button class="btn btn-secondary" type="button">Clear filters</button>
 *   </app-empty-state>
 */
@Component({
  selector: 'app-empty-state',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty">
      <app-icon [name]="icon()" />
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

    .empty__title {
      font-size: var(--text-lg);
      font-weight: 500;
      letter-spacing: -0.02em;
      line-height: 1.25;
    }
  `,
})
export class EmptyState {
  readonly heading = input.required<string>();
  readonly message = input<string>();
  /** Sprite icon name; a neutral list icon by default. */
  readonly icon = input('list');
}
