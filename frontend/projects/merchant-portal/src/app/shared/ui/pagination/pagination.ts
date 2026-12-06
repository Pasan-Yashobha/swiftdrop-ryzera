import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { PageInfo } from '../../../core/models/page.model';

/** Previous / next pager with a "Showing x-y of n" summary. Pass the whole page response as `info`. */
@Component({
  selector: 'app-pagination',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (info().totalElements > 0) {
      <nav class="pagination" aria-label="Pagination">
        <p class="pagination__summary">
          Showing {{ firstItem() }}-{{ lastItem() }} of {{ info().totalElements }}
        </p>
        <div class="pagination__controls">
          <button
            type="button"
            class="btn btn-secondary"
            [disabled]="info().page <= 0"
            (click)="go(info().page - 1)"
          >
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
          </button>
        </div>
      </nav>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .pagination__summary {
      margin: 0;
    }
    .pagination__controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
    }
    .pagination__page {
      color: var(--sd-ink);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class Pagination {
  readonly info = input.required<PageInfo>();
  /** Emits the zero-based page the user asked for. */
  readonly pageChange = output<number>();

  protected readonly firstItem = computed(() => this.info().page * this.info().size + 1);
  protected readonly lastItem = computed(() =>
    Math.min((this.info().page + 1) * this.info().size, this.info().totalElements),
  );

  protected go(page: number): void {
    this.pageChange.emit(page);
  }
}
