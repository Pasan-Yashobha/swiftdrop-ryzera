import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { OrderStatusChange } from '../../../core/models/order.model';
import { WhenPipe } from '../../../shared/pipes/when.pipe';
import { statusPresentation } from '../../../shared/ui/status-badge/status-badge';

/**
 * Status history as an ordered list, newest first like the public tracking page, so the current state is the
 * first thing read. The current state is marked in text as well as by style.
 */
@Component({
  selector: 'app-order-timeline',
  imports: [WhenPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './order-timeline.html',
  styleUrl: './order-timeline.css',
})
export class OrderTimeline {
  readonly history = input.required<readonly OrderStatusChange[]>();

  protected readonly steps = computed(() => {
    // Oldest first, keeping the server's order for equal times; then reversed so the newest leads.
    const ordered = [...this.history()].sort(
      (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt),
    );
    return ordered
      .map((change, index) => ({
        ...change,
        label: statusPresentation(change.toStatus).label,
        current: index === ordered.length - 1,
      }))
      .reverse();
  });
}
