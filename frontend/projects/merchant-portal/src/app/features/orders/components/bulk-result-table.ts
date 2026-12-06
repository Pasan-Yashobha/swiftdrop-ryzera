import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BulkRowResult } from '../../../core/models/order.model';
import { describeRowError } from '../util/bulk-row-message';

/** One line per file row: created (with a link to the order) or rejected (with the reasons in words). */
@Component({
  selector: 'app-bulk-result-table',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './bulk-result-table.html',
  styleUrl: './bulk-result-table.css',
})
export class BulkResultTable {
  readonly results = input.required<readonly BulkRowResult[]>();

  protected readonly failedOnly = signal(false);
  protected readonly failedCount = computed(
    () => this.results().filter((result) => result.status === 'FAILED').length,
  );
  protected readonly visibleRows = computed(() =>
    (this.failedOnly()
      ? this.results().filter((result) => result.status === 'FAILED')
      : this.results()
    ).map((result) => ({ ...result, messages: (result.errors ?? []).map(describeRowError) })),
  );

  protected setFailedOnly(event: Event): void {
    this.failedOnly.set((event.target as HTMLInputElement).checked);
  }
}
