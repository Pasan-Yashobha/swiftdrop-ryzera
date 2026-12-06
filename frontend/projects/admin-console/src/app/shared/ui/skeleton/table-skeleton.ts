import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Loading placeholder for a list: grey bars in the shape of table rows (shared `.skeleton`), announced once to
 * screen readers with the label.
 */
@Component({
  selector: 'app-table-skeleton',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-wrap skeleton-table" aria-busy="true">
      <span class="visually-hidden" role="status">{{ label() }}</span>
      @for (row of rowList(); track row) {
        <div class="skeleton-table__row" aria-hidden="true">
          @for (column of columnList(); track column) {
            <span class="skeleton"></span>
          }
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .skeleton-table__row {
      display: grid;
      grid-auto-columns: minmax(0, 1fr);
      grid-auto-flow: column;
      gap: var(--space-5);
      align-items: center;
      padding: 1.15rem 1rem;
      border-bottom: 1px solid var(--color-border);
    }

    .skeleton-table__row:last-child {
      border-bottom: 0;
    }

    .skeleton {
      width: 82%;
      height: 0.8rem;
      min-height: 0;
    }

    /* Slightly different bar lengths, so the placeholder does not read as a grid of identical blocks. */
    .skeleton:nth-child(3n + 2) {
      width: 64%;
    }

    .skeleton:nth-child(3n) {
      width: 48%;
    }

    .skeleton-table__row:nth-child(even) .skeleton:first-child {
      width: 70%;
    }
  `,
})
export class TableSkeleton {
  readonly label = input('Loading');
  readonly rows = input(5);
  readonly columns = input(4);

  protected readonly rowList = computed(() => Array.from({ length: this.rows() }, (_, i) => i));
  protected readonly columnList = computed(() => Array.from({ length: this.columns() }, (_, i) => i));
}
