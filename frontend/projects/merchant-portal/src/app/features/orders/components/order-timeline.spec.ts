import { TestBed } from '@angular/core/testing';
import { OrderStatusChange } from '../../../core/models/order.model';
import { element } from '../../../core/testing/dom';
import { OrderTimeline } from './order-timeline';

function render(history: OrderStatusChange[]) {
  const fixture = TestBed.createComponent(OrderTimeline);
  fixture.componentRef.setInput('history', history);
  fixture.detectChanges();
  return fixture;
}

const HISTORY: OrderStatusChange[] = [
  {
    fromStatus: 'IN_TRANSIT',
    toStatus: 'FAILED',
    occurredAt: '2026-10-03T10:00:00Z',
    note: 'Recipient unavailable',
  },
  { fromStatus: null, toStatus: 'CREATED', occurredAt: '2026-10-01T08:00:00Z', note: null },
  {
    fromStatus: 'CREATED',
    toStatus: 'IN_TRANSIT',
    occurredAt: '2026-10-02T09:30:00Z',
    note: null,
  },
];

describe('OrderTimeline', () => {
  const titles = (root: HTMLElement) =>
    Array.from(root.querySelectorAll('li strong')).map((title) => title.textContent?.trim());

  it('lists the steps newest first even when the history arrives unsorted', () => {
    expect(titles(element(render(HISTORY)))).toEqual(['Failed', 'In transit', 'Created']);
  });

  it('is an ordered list with an accessible name that says the order', () => {
    const list = element(render(HISTORY)).querySelector('ol');

    expect(list?.getAttribute('aria-label')).toBe('Status history, newest first');
    expect(list?.classList).toContain('timeline');
  });

  it('marks only the latest step as the current status, in words', () => {
    const items = Array.from(element(render(HISTORY)).querySelectorAll('li'));

    expect(items.map((item) => item.classList.contains('timeline__item--current'))).toEqual([
      true,
      false,
      false,
    ]);
    expect(items.slice(1).every((item) => item.classList.contains('timeline__item--done'))).toBeTrue();
    expect(items[0].textContent).toContain('Current status');
    expect(element(render(HISTORY)).querySelectorAll('.order-step__current').length).toBe(1);
  });

  it('shows the time in Sri Lanka format, machine-readable too, and the note when present', () => {
    const items = Array.from(element(render(HISTORY)).querySelectorAll('li'));
    const oldest = items[2].querySelector('time');

    expect(oldest?.getAttribute('datetime')).toBe('2026-10-01T08:00:00Z');
    expect(oldest?.textContent).toBe('1 Oct 2026, 1:30 pm');
    expect(items[0].textContent).toContain('Recipient unavailable');
    expect(items[1].querySelector('.order-step__note')).toBeNull();
  });

  it('keeps the order of steps that happened at the same time', () => {
    const at = '2026-10-01T08:00:00Z';
    const root = element(
      render([
        { fromStatus: null, toStatus: 'CREATED', occurredAt: at, note: null },
        { fromStatus: 'CREATED', toStatus: 'ASSIGNED', occurredAt: at, note: null },
      ]),
    );

    expect(titles(root)).toEqual(['Rider assigned', 'Created']);
  });

  it('says so when there is no history yet', () => {
    const fixture = render([]);

    expect(element(fixture).querySelector('ol')).toBeNull();
    expect(element(fixture).textContent).toContain('No status updates yet');
  });
});
