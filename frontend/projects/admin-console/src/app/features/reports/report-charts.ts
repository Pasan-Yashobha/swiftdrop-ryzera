import { DailyDeliveryPoint } from '../../core/models/reports.model';

/**
 * Pure layout helpers for the report charts. Everything is computed in CSS pixels for the measured width of the
 * chart box, so text inside the SVG keeps its real size at every screen width (no viewBox scaling).
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86_400_000;
/** Longest range that is drawn day by day with the empty days filled in. */
export const MAX_FILLED_DAYS = 400;

/** `2026-12-05` (a calendar day, no time zone) to a UTC date at midnight, or null. */
function parseDay(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) {
    return null;
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `2026-12-05` to `5 Dec`. */
export function shortDay(day: string): string {
  const date = parseDay(day);
  return date ? `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}` : day;
}

/** `2026-12-05` to `5 Dec 2026`. */
export function longDay(day: string): string {
  const date = parseDay(day);
  return date ? `${shortDay(day)} ${date.getUTCFullYear()}` : day;
}

/** Number of calendar days from `from` to `to`, both included; 0 when either is missing or the range is reversed. */
export function daysInRange(from: string, to: string): number {
  const start = parseDay(from);
  const end = parseDay(to);
  if (!start || !end || start > end) {
    return 0;
  }
  return Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
}

/**
 * The API only returns days that had activity. For a time axis every day of the range must be present, so the
 * missing ones are added with zeros. Points are sorted by day.
 */
export function fillDays(points: readonly DailyDeliveryPoint[], from: string, to: string): DailyDeliveryPoint[] {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const count = daysInRange(from, to);
  const start = parseDay(from);
  if (!start || count === 0 || count > MAX_FILLED_DAYS) {
    return sorted;
  }
  const byDay = new Map(sorted.map((point) => [point.date.slice(0, 10), point]));
  return Array.from({ length: count }, (_, i) => {
    const key = dayKey(new Date(start.getTime() + i * DAY_MS));
    return byDay.get(key) ?? { date: key, created: 0, delivered: 0, failed: 0 };
  });
}

/** A round number at or above the value (1, 2, 5, 10, 20, 50, ...), so the top line has a readable label. */
export function niceMax(value: number): number {
  if (value <= 1) {
    return 1;
  }
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) {
    if (step * magnitude >= value) {
      return step * magnitude;
    }
  }
  return 10 * magnitude;
}

export interface AxisTick {
  x: number;
  label: string;
}

export interface Frame {
  /** Width of the SVG; wider than the box only when the days cannot fit (the box then scrolls). */
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Value of the top line. */
  max: number;
  ticks: AxisTick[];
}

const HEIGHT = 232;
const TOP = 26;
const BOTTOM_GAP = 30;
const LEFT = 34;
/** Minimum horizontal distance between two day labels. */
const TICK_GAP = 58;

function ticksFor(days: readonly string[], xs: readonly number[]): AxisTick[] {
  if (days.length === 0) {
    return [];
  }
  const step = xs.length > 1 ? xs[1] - xs[0] : TICK_GAP;
  const every = Math.max(1, Math.ceil(TICK_GAP / Math.max(step, 1)));
  const ticks: AxisTick[] = [];
  // Count back from the last day, so the most recent day always has a label.
  for (let i = days.length - 1; i >= 0; i -= every) {
    ticks.unshift({ x: xs[i], label: shortDay(days[i]) });
  }
  return ticks;
}

export interface LineSeries {
  points: string;
  markers: { x: number; y: number; value: number; day: string }[];
  /** Direct label at the end of the line. */
  label: { x: number; y: number; text: string };
}

export interface LineChart extends Frame {
  created: LineSeries;
  delivered: LineSeries;
  /** Marker radius; markers shrink when the days sit close together and only the last one stays when they crowd. */
  marker: number;
}

/** Created and delivered per day as two lines with markers, labelled at their right end. */
export function lineChart(points: readonly DailyDeliveryPoint[], available: number): LineChart | null {
  if (points.length === 0) {
    return null;
  }
  const right = 86;
  const minStep = 6;
  const inner = Math.max(available - LEFT - right, (points.length - 1) * minStep, 40);
  const width = LEFT + inner + right;
  const bottom = HEIGHT - BOTTOM_GAP;
  const max = niceMax(Math.max(...points.map((p) => Math.max(p.created, p.delivered))));
  const step = points.length > 1 ? inner / (points.length - 1) : 0;
  const xs = points.map((_, i) => (points.length > 1 ? LEFT + i * step : LEFT + inner / 2));
  const y = (value: number) => bottom - (value / max) * (bottom - TOP);

  const marker = points.length === 1 || step >= 16 ? 4.5 : step >= 9 ? 3 : 0;
  const series = (pick: (p: DailyDeliveryPoint) => number, name: string): LineSeries => {
    const markers = points.map((p, i) => ({ x: xs[i], y: y(pick(p)), value: pick(p), day: p.date }));
    const last = markers[markers.length - 1];
    return {
      points: markers.map((m) => `${m.x},${m.y}`).join(' '),
      markers: marker > 0 ? markers : [last],
      label: { x: last.x + 10, y: last.y, text: `${name} ${last.value}` },
    };
  };
  const created = series((p) => p.created, 'Booked');
  const delivered = series((p) => p.delivered, 'Delivered');
  // Keep the two end labels apart when the lines end close together.
  const gap = created.label.y - delivered.label.y;
  if (Math.abs(gap) < 15) {
    const middle = (created.label.y + delivered.label.y) / 2;
    const upper = gap <= 0 ? created : delivered;
    const lower = upper === created ? delivered : created;
    upper.label.y = Math.max(TOP, middle - 8);
    lower.label.y = upper.label.y + 16;
  }
  return {
    width,
    height: HEIGHT,
    left: LEFT,
    right: LEFT + inner,
    top: TOP,
    bottom,
    max,
    ticks: ticksFor(
      points.map((p) => p.date),
      xs,
    ),
    created,
    delivered,
    marker: marker || 3.5,
  };
}

export interface StackedBar {
  day: string;
  x: number;
  width: number;
  delivered: number;
  failed: number;
  deliveredY: number;
  deliveredH: number;
  failedY: number;
  failedH: number;
  /** Total above the bar, only when the bars are wide enough to carry one. */
  total: { x: number; y: number; text: string } | null;
}

export interface StackedChart extends Frame {
  bars: StackedBar[];
}

/** Delivered and failed per day, stacked, with a 2 px gap between the segments. */
export function stackedChart(points: readonly DailyDeliveryPoint[], available: number): StackedChart | null {
  if (points.length === 0) {
    return null;
  }
  const right = 22;
  const minStep = 9;
  const inner = Math.max(available - LEFT - right, points.length * minStep, 40);
  const width = LEFT + inner + right;
  const bottom = HEIGHT - BOTTOM_GAP;
  const max = niceMax(Math.max(...points.map((p) => p.delivered + p.failed)));
  const step = inner / points.length;
  const barWidth = Math.max(4, Math.min(step * 0.62, 36));
  const scale = (value: number) => (value / max) * (bottom - TOP);
  const xs = points.map((_, i) => LEFT + i * step + step / 2);

  const bars = points.map((p, i): StackedBar => {
    const deliveredH = scale(p.delivered);
    const failedH = scale(p.failed);
    const deliveredY = bottom - deliveredH;
    const gap = p.delivered > 0 && p.failed > 0 ? 2 : 0;
    const failedY = deliveredY - gap - failedH;
    const total = p.delivered + p.failed;
    return {
      day: p.date,
      x: xs[i] - barWidth / 2,
      width: barWidth,
      delivered: p.delivered,
      failed: p.failed,
      deliveredY,
      deliveredH,
      failedY,
      failedH,
      total: total > 0 && step >= 22 ? { x: xs[i], y: failedY - 6, text: String(total) } : null,
    };
  });
  return {
    width,
    height: HEIGHT,
    left: LEFT,
    right: LEFT + inner,
    top: TOP,
    bottom,
    max,
    ticks: ticksFor(
      points.map((p) => p.date),
      xs,
    ),
    bars,
  };
}

/** `45` to `45 min`, `80` to `1 h 20 min`, under a minute reads as such. */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) {
    return '';
  }
  if (minutes < 1) {
    return 'Under 1 min';
  }
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) {
    return `${rest} min`;
  }
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** A 0..1 rate as `80.0%`; empty when there is no rate. */
export function formatRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || Number.isNaN(rate)) {
    return '';
  }
  return `${(rate * 100).toFixed(1)}%`;
}

/** Placeholder names the reporting service uses when it does not know the real name (`Zone-03c010cd`). */
export function isPlaceholderName(name: string | null | undefined, prefix: 'Zone' | 'Courier'): boolean {
  return !name || new RegExp(`^${prefix}-[0-9a-f]{6,}$`, 'i').test(name.trim());
}
