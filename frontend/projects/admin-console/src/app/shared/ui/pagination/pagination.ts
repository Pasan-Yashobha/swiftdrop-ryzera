import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { PageInfo } from '../../../core/models/page.model';

/** Previous / next pager with a "Showing 1 to 20 of 54" summary. Pass the whole page response as `info`. */
@Component({
  selector: 'app-pagination',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (info().totalElements > 0) {
      <nav class="pagination" aria-label="Pages">
        <p>
          Showing {{ firstItem() }} to {{ lastItem() }} of {{ total() }}
        </p>
        @if (info().totalPages > 1) {
          <div class="pagination__controls">
            <button
              type="button"
              class="btn btn-secondary"
              [disabled]="info().page <= 0"
              (click)="go(info().page - 1)"
            >
              <svg class="icon" aria-hidden="true"><use href="img/icons.svg#chevron-left" /></svg>
              Previous
            </button>
            <span class="pagination__page" aria-current="page"
              >Page {{ info().page + 1 }} of {{ info().totalPages }}</span
            >
            <button
              type="button"
              class="btn btn-secondary"
              [disabled]="info().page + 1 >= info().totalPages"
              (click)="go(info().page + 1)"
            >
              Next
              <svg class="icon" aria-hidden="true"><use href="img/icons.svg#chevron-right" /></svg>
            </button>
          </div>
        }
      </nav>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .pagination__controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
    }

    .pagination__page {
      color: var(--color-text);
      white-space: nowrap;
    }
  `,
})
export class Pagination {
  readonly info = input.required<PageInfo>();
  /** Emits the zero-based page the user asked for. */
  readonly pageChange = output<number>();

  protected readonly firstItem = computed(() =>
    (this.info().page * this.info().size + 1).toLocaleString('en-US'),
  );
  protected readonly lastItem = computed(() =>
    Math.min((this.info().page + 1) * this.info().size, this.info().totalElements).toLocaleString(
      'en-US',
    ),
  );
  protected readonly total = computed(() => this.info().totalElements.toLocaleString('en-US'));

  protected go(page: number): void {
    this.pageChange.emit(page);
  }
}
