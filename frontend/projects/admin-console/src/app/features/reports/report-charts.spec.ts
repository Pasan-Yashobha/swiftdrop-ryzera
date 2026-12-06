import {
  daysInRange,
  fillDays,
  formatMinutes,
  formatRate,
  isPlaceholderName,
  lineChart,
  longDay,
  niceMax,
  shortDay,
  stackedChart,
} from './report-charts';

describe('report chart helpers', () => {
  const point = (date: string, created = 0, delivered = 0, failed = 0) => ({ date, created, delivered, failed });

  it('writes days the way people read them, without a time zone shift', () => {
    expect(shortDay('2026-12-05')).toBe('5 Dec');
    expect(longDay('2026-01-31')).toBe('31 Jan 2026');
    expect(daysInRange('2026-11-29', '2026-12-05')).toBe(7);
    expect(daysInRange('2026-12-05', '2026-11-29')).toBe(0);
  });

  it('fills the quiet days of the range with zeros, in order', () => {
    const filled = fillDays([point('2026-12-03', 4, 1), point('2026-12-01', 2)], '2026-11-30', '2026-12-03');
    expect(filled.map((p) => p.date)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']);
    expect(filled.map((p) => p.created)).toEqual([0, 2, 0, 4]);
  });

  it('rounds the top line up to a readable number', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(4)).toBe(5);
    expect(niceMax(13)).toBe(20);
    expect(niceMax(120)).toBe(200);
  });

  it('lays a line chart out in real pixels with direct labels at the end', () => {
    const chart = lineChart([point('2026-12-04', 4, 2), point('2026-12-05', 6, 3)], 500)!;
    expect(chart.width).toBe(500);
    expect(chart.max).toBe(10);
    expect(chart.created.label.text).toBe('Booked 6');
    expect(chart.delivered.label.text).toBe('Delivered 3');
    expect(Math.abs(chart.created.label.y - chart.delivered.label.y)).toBeGreaterThanOrEqual(15);
    expect(chart.ticks.map((t) => t.label)).toEqual(['4 Dec', '5 Dec']);
    expect(lineChart([], 500)).toBeNull();
  });

  it('keeps only the last marker and thins the day labels when 30 days share a phone-width chart', () => {
    const days = Array.from({ length: 30 }, (_, i) => point(`2026-11-${String(i + 1).padStart(2, '0')}`, i, i));
    const chart = lineChart(days, 300)!;
    expect(chart.created.markers.length).toBe(1);
    expect(chart.ticks.length).toBeLessThan(6);
    expect(chart.ticks[chart.ticks.length - 1].label).toBe('30 Nov');
  });

  it('stacks failed attempts on delivered parcels with a gap, and widens the chart instead of squashing bars', () => {
    const chart = stackedChart([point('2026-12-05', 0, 6, 2)], 400)!;
    const [bar] = chart.bars;
    expect(bar.failedY + bar.failedH).toBeCloseTo(bar.deliveredY - 2, 5);
    expect(bar.total?.text).toBe('8');

    const many = Array.from({ length: 60 }, (_, i) => point(`2026-10-${i}`, 0, 1, 0));
    expect(stackedChart(many, 300)!.width).toBeGreaterThan(300);
  });

  it('formats rates, minutes and placeholder names', () => {
    expect(formatRate(0.909)).toBe('90.9%');
    expect(formatRate(null)).toBe('');
    expect(formatMinutes(0)).toBe('Under 1 min');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(80)).toBe('1 h 20 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(isPlaceholderName('Zone-03c010cd', 'Zone')).toBeTrue();
    expect(isPlaceholderName('Kandy', 'Zone')).toBeFalse();
    expect(isPlaceholderName('Courier-a0000000', 'Courier')).toBeTrue();
  });
});
