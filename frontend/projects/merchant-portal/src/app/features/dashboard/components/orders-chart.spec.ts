import { TestBed } from '@angular/core/testing';
import { DailyOrderCount } from '../../../core/models/order.model';
import { element } from '../../../core/testing/dom';
import { OrdersChart } from './orders-chart';

const WEEK: DailyOrderCount[] = [
  { date: '2026-10-26', count: 0 },
  { date: '2026-10-27', count: 4 },
  { date: '2026-10-28', count: 9 },
  { date: '2026-10-29', count: 1 },
  { date: '2026-10-30', count: 0 },
  { date: '2026-10-31', count: 2 },
  { date: '2026-11-01', count: 3 },
];

function render(days: DailyOrderCount[]) {
  const fixture = TestBed.createComponent(OrdersChart);
  fixture.componentRef.setInput('days', days);
  fixture.detectChanges();
  return fixture;
}

function heights(root: HTMLElement): number[] {
  return Array.from(root.querySelectorAll<HTMLElement>('.chart__bar')).map((bar) =>
    parseFloat(bar.style.height),
  );
}

describe('OrdersChart', () => {
  it('draws one bar per day with heights in proportion to the counts, the tallest filling the plot', () => {
    const bars = heights(element(render(WEEK)));

    expect(bars.length).toBe(7);
    expect(bars[0]).toBe(0);
    expect(bars[2]).toBe(100);
    expect(bars[1] / bars[3]).toBeCloseTo(4, 5);
  });

  it('keeps a visible stub for a day without orders', () => {
    const root = element(render(WEEK));

    expect(root.querySelectorAll('.chart__bar--zero').length).toBe(2);
  });

  it('labels each bar with its count, the weekday and the day of the month', () => {
    const root = element(render(WEEK));
    const values = Array.from(root.querySelectorAll('.chart__value')).map((v) => v.textContent?.trim());
    const days = Array.from(root.querySelectorAll('.chart__day')).map((d) =>
      d.textContent?.replace(/\s+/g, ' ').trim(),
    );

    expect(values).toEqual(['0', '4', '9', '1', '0', '2', '3']);
    expect(days[0]).toBe('Mon26');
    expect(days[6]).toBe('Sun1');
  });

  it('hides the drawing from assistive technology and offers the numbers as text', () => {
    const root = element(render(WEEK));
    const figure = root.querySelector('figure') as HTMLElement;
    const summary = root.querySelector('figcaption') as HTMLElement;

    expect(root.querySelector('.chart__plot')?.getAttribute('aria-hidden')).toBe('true');
    expect(figure.getAttribute('aria-describedby')).toBe(summary.id);
    expect(summary.textContent).toBe(
      '19 orders in the last 7 days. The busiest day was Wednesday 28 October, with 9.',
    );
  });

  it('has a visually hidden table with every day and its count', () => {
    const root = element(render(WEEK));
    const rows = Array.from(root.querySelectorAll('table tbody tr')).map((row) =>
      Array.from(row.children).map((cell) => cell.textContent?.trim()),
    );

    expect(root.querySelector('table caption')?.textContent).toContain('Orders created per day');
    expect(rows.length).toBe(7);
    expect(rows[2]).toEqual(['Wednesday 28 October', '9']);
    expect(root.querySelector('table')?.classList).toContain('visually-hidden');
  });

  it('says so when there were no orders', () => {
    const root = element(render(WEEK.map((day) => ({ ...day, count: 0 }))));

    expect(root.querySelector('figcaption')?.textContent).toBe(
      'No orders were created in the last 7 days.',
    );
    expect(heights(root).every((height) => height === 0)).toBeTrue();
  });

  it('uses singular wording for a single order and never shows a time zone shifted day', () => {
    const root = element(render([{ date: '2026-11-01', count: 1 }]));

    expect(root.querySelector('figcaption')?.textContent).toContain('1 order in the last 7 days');
    expect(root.querySelector('table tbody th')?.textContent).toBe('Sunday 1 November');
  });
});
