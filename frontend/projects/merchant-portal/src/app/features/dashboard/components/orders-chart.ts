import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DailyOrderCount } from '../../../core/models/order.model';

// Stats dates are calendar days; format them in UTC so the viewer's time zone cannot shift them.
const SHORT_DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const DAY_OF_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' });
const LONG_DAY = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

let nextChartId = 0;

/**
 * Orders per day as a column chart built from plain elements, so the labels keep their real size on a phone.
 * The drawing is hidden from assistive technology; the same numbers are in a visually hidden table, and a
 * one-line summary is shown under the chart for everyone.
 */
@Component({
  selector: 'app-orders-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './orders-chart.html',
  styleUrl: './orders-chart.css',
})
export class OrdersChart {
  /** One entry per day, oldest first. */
  readonly days = input.required<readonly DailyOrderCount[]>();

  protected readonly summaryId = `orders-chart-summary-${nextChartId++}`;

  protected readonly total = computed(() => this.days().reduce((sum, day) => sum + day.count, 0));

  protected readonly summary = computed(() => {
    const total = this.total();
    if (total === 0) {
      return 'No orders were created in the last 7 days.';
    }
    const busiest = this.days().reduce((best, day) => (day.count > best.count ? day : best));
    return `${total} ${total === 1 ? 'order' : 'orders'} in the last 7 days. The busiest day was ${describeDay(busiest.date)}, with ${busiest.count}.`;
  });

  protected readonly bars = computed(() => {
    const days = this.days();
    const peak = Math.max(1, ...days.map((day) => day.count));
    return days.map((day) => ({
      date: day.date,
      count: day.count,
      /** Share of the tallest bar, in percent of the plot height. */
      height: (day.count / peak) * 100,
      weekday: SHORT_DAY.format(utcDate(day.date)),
      dayOfMonth: DAY_OF_MONTH.format(utcDate(day.date)),
      description: describeDay(day.date),
    }));
  });
}

function utcDate(isoDay: string): Date {
  return new Date(`${isoDay}T00:00:00Z`);
}

/** "Wednesday 28 October". */
function describeDay(isoDay: string): string {
  return LONG_DAY.format(utcDate(isoDay)).replace(',', '');
}
