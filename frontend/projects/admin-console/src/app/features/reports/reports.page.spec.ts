import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '../../core/http/error.interceptor';
import {
  CourierPerformance,
  DailyDeliveryPoint,
  ReportSummary,
  ZoneDeliveryStats,
} from '../../core/models/reports.model';
import { signIn } from '../../core/testing/auth';
import { buttonByText, element, query } from '../../core/testing/dom';
import { rangeProblem, ReportsPage } from './reports.page';

describe('ReportsPage', () => {
  let fixture: ComponentFixture<ReportsPage>;
  let component: ReportsPage;
  let http: HttpTestingController;

  const mockSummary: ReportSummary = {
    created: 25,
    delivered: 20,
    failed: 5,
    returned: 2,
    attemptRate: 0.8,
    finalOutcomeRate: 0.909,
    activeCouriers: 4,
    reconciliationMismatch: false,
    lastUpdatedAt: '2026-11-21T18:00:00Z',
  };

  const mockDaily: DailyDeliveryPoint[] = [
    { date: '2026-11-20', created: 12, delivered: 10, failed: 2 },
    { date: '2026-11-21', created: 13, delivered: 10, failed: 3 },
  ];

  const mockCouriers: CourierPerformance[] = [
    {
      courierId: 'c1',
      courierName: 'Kamal Perera',
      assignedCount: 15,
      reassignedAwayCount: 1,
      deliveredCount: 12,
      failedAttempts: 2,
      totalMinutes: 480,
      timedCount: 12,
      averageDeliveryMinutes: 40.0,
    },
    {
      courierId: 'c2',
      courierName: 'Nimal Fernando',
      assignedCount: 10,
      reassignedAwayCount: 0,
      deliveredCount: 8,
      failedAttempts: 3,
      totalMinutes: 400,
      timedCount: 8,
      averageDeliveryMinutes: 50.0,
    },
  ];

  const mockZones: ZoneDeliveryStats[] = [
    {
      zoneId: 'z1',
      zoneName: 'Colombo Central',
      createdCount: 15,
      deliveredCount: 12,
      failedCount: 3,
      feeTotal: 6000,
    },
    {
      zoneId: 'z2',
      zoneName: 'Greater Colombo',
      createdCount: 10,
      deliveredCount: 8,
      failedCount: 2,
      feeTotal: 4000,
    },
  ];

  beforeEach(() => {
    // "Today" is 21 Nov 2026, so the default "Last 7 days" covers the mock days.
    // Start signed out: a session left by another spec would trigger the administrator name look-ups.
    sessionStorage.clear();
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 10, 21, 12, 0));
    TestBed.configureTestingModule({
      imports: [ReportsPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ReportsPage);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    jasmine.clock().uninstall();
    sessionStorage.clear();
    http.verify();
  });

  function flushRequests(
    summary = mockSummary,
    daily = mockDaily,
    couriers = mockCouriers,
    zones = mockZones,
  ) {
    http.expectOne((r) => r.url.endsWith('/admin/reports/summary')).flush(summary);
    http.expectOne((r) => r.url.endsWith('/admin/reports/deliveries-per-day')).flush(daily);
    http.expectOne((r) => r.url.endsWith('/admin/reports/courier-performance')).flush(couriers);
    http.expectOne((r) => r.url.endsWith('/admin/reports/zones')).flush(zones);
  }

  it('shows loading skeleton while data is in flight', () => {
    fixture.detectChanges();

    const summaryBlock = query(fixture, '[aria-labelledby="kpi-title"]');
    expect(summaryBlock.getAttribute('aria-busy')).toBe('true');
    expect(element(fixture).querySelectorAll('.kpi--skeleton').length).toBe(8);
    expect(element(fixture).querySelectorAll('.chart-skeleton').length).toBe(2);
    expect(element(fixture).querySelector('app-table-skeleton')).not.toBeNull();

    flushRequests();
    fixture.detectChanges();

    expect(element(fixture).querySelector('.kpi--skeleton')).toBeNull();
    expect(element(fixture).querySelector('.chart-skeleton')).toBeNull();
    expect(summaryBlock.getAttribute('aria-busy')).toBeNull();
  });

  it('renders the figures in words: rates with one decimal, fees in LKR, names instead of ids', () => {
    fixture.detectChanges();
    flushRequests();
    fixture.detectChanges();

    const el = element(fixture);
    expect(el.querySelector('h1')?.textContent).toBe('Reports');
    const kpis = Array.from(el.querySelectorAll('.kpi')).map((k) => k.textContent?.replace(/\s+/g, ' ').trim());
    expect(kpis).toContain(jasmine.stringContaining('Parcels booked 25'));
    expect(kpis).toContain(jasmine.stringContaining('Delivered 20'));
    expect(kpis).toContain(jasmine.stringContaining('Returned 2'));
    expect(kpis).toContain(jasmine.stringContaining('Attempt success 80.0%'));
    expect(kpis).toContain(jasmine.stringContaining('Final delivery rate 90.9%'));
    expect(kpis).toContain(jasmine.stringContaining('Active riders 4'));
    expect(kpis).toContain(jasmine.stringContaining('Delivery fees LKR 10,000.00'));
    expect(el.textContent).toContain('Figures updated 21 Nov 2026');
    expect(el.textContent).toContain('Kamal Perera');
    expect(el.textContent).toContain('40 min');
    expect(el.textContent).toContain('Colombo Central');
    expect(el.textContent).toContain('LKR 6,000.00 in fees');
    expect(el.textContent).not.toContain('c1');
    expect(el.textContent).not.toMatch(/2026-11-2\d/);
  });

  it('shows empty state when no delivery records exist for the window', () => {
    fixture.detectChanges();
    flushRequests(
      {
        ...mockSummary,
        created: 0,
        delivered: 0,
        failed: 0,
        returned: 0,
        attemptRate: null,
        finalOutcomeRate: null,
        activeCouriers: 0,
      },
      [],
      [],
      [],
    );
    fixture.detectChanges();

    const empty = element(fixture).querySelector('[aria-labelledby="kpi-title"] app-empty-state');
    expect(empty?.textContent).toContain('No deliveries in this period.');
    expect(element(fixture).querySelector('.kpi-grid')).toBeNull();
  });

  it('shows the summary error on its own panel and retries only the summary', () => {
    fixture.detectChanges();

    http.expectOne((r) => r.url.endsWith('/admin/reports/deliveries-per-day')).flush([]);
    http.expectOne((r) => r.url.endsWith('/admin/reports/courier-performance')).flush([]);
    http.expectOne((r) => r.url.endsWith('/admin/reports/zones')).flush([]);
    http.expectOne((r) => r.url.endsWith('/admin/reports/summary')).flush(
      { code: 'INTERNAL_ERROR', message: 'Database query failed' },
      { status: 500, statusText: 'Server Error' },
    );
    fixture.detectChanges();

    const errorAlert = query(fixture, '[aria-labelledby="kpi-title"] app-error-alert');
    expect(errorAlert.textContent).toContain('We could not load the summary');
    expect(errorAlert.textContent).not.toContain('Database query failed');
    // The other panels still show their own state.
    expect(element(fixture).querySelectorAll('app-error-alert .alert').length).toBe(1);

    buttonByText(fixture, 'Try again').click();
    fixture.detectChanges();

    http.expectOne((r) => r.url.endsWith('/admin/reports/summary')).flush(mockSummary);
    fixture.detectChanges();

    expect(element(fixture).querySelector('app-error-alert .alert')).toBeNull();
    expect(element(fixture).textContent).toContain('Parcels booked');
  });

  it('triggers CSV download with date range naming when Export CSV is clicked', () => {
    spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
    spyOn(URL, 'revokeObjectURL');
    const clickSpy = spyOn(HTMLAnchorElement.prototype, 'click');

    fixture.detectChanges();
    flushRequests();
    fixture.detectChanges();

    const exportBtn = buttonByText(fixture, 'Download CSV');
    exportBtn.click();
    fixture.detectChanges();

    const csvReq = http.expectOne(
      (r) => r.url.endsWith('/admin/reports/summary') && r.params.get('format') === 'csv',
    );
    expect(csvReq.request.responseType).toBe('blob');
    const fakeBlob = new Blob(['created,delivered\n25,20'], { type: 'text/csv' });
    csvReq.flush(fakeBlob);
    fixture.detectChanges();

    const clickedLink = clickSpy.calls.mostRecent().object as HTMLAnchorElement;
    expect(clickedLink.download).toMatch(/^reports-.*\.csv$/);
  });

  it('applies presets like Today and reloads the data', () => {
    fixture.detectChanges();
    flushRequests();
    fixture.detectChanges();

    const todayBtn = buttonByText(fixture, 'Today');
    todayBtn.click();
    fixture.detectChanges();

    // Should issue new requests
    flushRequests();
    fixture.detectChanges();
    expect(component.preset()).toBe('today');
  });

  describe('changing a filter while a load is still in flight', () => {
    const reportRequests = () => http.match((r) => r.url.includes('/admin/reports/'));

    it('cancels the stale request and reloads for the new date range', () => {
      fixture.detectChanges();
      const stale = reportRequests();
      expect(stale.length).toBe(4);
      const staleFrom = stale[0].request.params.get('from');

      component.applyPreset('today');

      expect(stale.every((request) => request.cancelled)).toBeTrue();
      expect(component.loading()).toBeTrue();
      const summary = http.expectOne((r) => r.url.endsWith('/admin/reports/summary'));
      expect(summary.request.params.get('from')).toBe(component.from());
      expect(summary.request.params.get('from')).toBe(summary.request.params.get('to'));
      expect(summary.request.params.get('from')).not.toBe(staleFrom);
      summary.flush({ ...mockSummary, created: 3 });
      http.expectOne((r) => r.url.endsWith('/admin/reports/deliveries-per-day')).flush(mockDaily);
      http.expectOne((r) => r.url.endsWith('/admin/reports/courier-performance')).flush([]);
      http.expectOne((r) => r.url.endsWith('/admin/reports/zones')).flush([]);

      expect(component.summary()?.created).toBe(3);
      expect(component.loading()).toBeFalse();
    });

    it('sends the new zone filter and reloads only the daily charts', () => {
      fixture.detectChanges();
      const stale = reportRequests();
      const staleDaily = stale.find((r) => r.request.url.endsWith('/deliveries-per-day'))!;
      stale.filter((r) => r !== staleDaily).forEach((r) => r.flush(r.request.url.endsWith('summary') ? mockSummary : []));

      component.onZoneChange('z2');

      expect(staleDaily.cancelled).toBeTrue();
      const daily = http.expectOne((r) => r.url.endsWith('/admin/reports/deliveries-per-day'));
      expect(daily.request.params.get('zoneId')).toBe('z2');
      daily.flush(mockDaily);
      http.expectNone((r) => r.url.endsWith('/admin/reports/summary'));
      expect(component.loading()).toBeFalse();
    });

    it('applies a custom range picked while the previous load is running', () => {
      fixture.detectChanges();
      const stale = reportRequests();

      component.from.set('2026-10-01');
      component.to.set('2026-10-31');
      component.onCustomDateChange();

      expect(stale.every((request) => request.cancelled)).toBeTrue();
      const summary = http.expectOne((r) => r.url.endsWith('/admin/reports/summary'));
      expect(summary.request.params.get('from')).toBe('2026-10-01');
      expect(summary.request.params.get('to')).toBe('2026-10-31');
      summary.flush(mockSummary);
      http.expectOne((r) => r.url.endsWith('/admin/reports/deliveries-per-day')).flush(mockDaily);
      http.expectOne((r) => r.url.endsWith('/admin/reports/courier-performance')).flush([]);
      http.expectOne((r) => r.url.endsWith('/admin/reports/zones')).flush([]);
      expect(component.preset()).toBe('custom');
    });
  });

  it('sorts couriers by column when clicking header', () => {
    fixture.detectChanges();
    flushRequests();
    fixture.detectChanges();

    expect(component.sortedCouriers()[0].courierName).toBe('Kamal Perera');

    const nameHeader = query(fixture, '.riders-table thead th');
    nameHeader.querySelector('button')!.click();
    fixture.detectChanges();

    expect(component.sortField()).toBe('courierName');
    expect(nameHeader.getAttribute('aria-sort')).toBe('ascending');
    expect(component.sortedCouriers().map((c) => c.courierName)).toEqual(['Kamal Perera', 'Nimal Fernando']);
  });

  it('displays reconciliation mismatch alert when flag is set', () => {
    fixture.detectChanges();
    flushRequests({
      ...mockSummary,
      reconciliationMismatch: true,
    });
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('These figures may be incomplete.');
  });

  it('offers Last 7 days, Last 30 days and This month and marks the chosen one', () => {
    fixture.detectChanges();
    flushRequests();
    fixture.detectChanges();

    const pressed = () =>
      Array.from(element(fixture).querySelectorAll('.range__preset'))
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.textContent?.trim());
    expect(pressed()).toEqual(['Last 7 days']);

    buttonByText(fixture, 'This month').click();
    fixture.detectChanges();
    const summary = http.expectOne((r) => r.url.endsWith('/admin/reports/summary'));
    expect(summary.request.params.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    expect(summary.request.params.get('to')).toBe(component.today());
    summary.flush(mockSummary);
    http.expectOne((r) => r.url.endsWith('/deliveries-per-day')).flush(mockDaily);
    http.expectOne((r) => r.url.endsWith('/courier-performance')).flush([]);
    http.expectOne((r) => r.url.endsWith('/zones')).flush([]);
    fixture.detectChanges();
    expect(pressed()).toEqual(['This month']);

    buttonByText(fixture, 'Last 30 days').click();
    const thirty = http.expectOne((r) => r.url.endsWith('/admin/reports/summary'));
    const from = new Date(`${thirty.request.params.get('from')}T00:00:00`);
    const to = new Date(`${thirty.request.params.get('to')}T00:00:00`);
    expect(Math.round((to.getTime() - from.getTime()) / 86400000)).toBe(29);
    thirty.flush(mockSummary);
    http.expectOne((r) => r.url.endsWith('/deliveries-per-day')).flush([]);
    http.expectOne((r) => r.url.endsWith('/courier-performance')).flush([]);
    http.expectOne((r) => r.url.endsWith('/zones')).flush([]);
  });

  it('refuses a range that ends before it starts and says how to fix it', () => {
    fixture.detectChanges();
    flushRequests();
    fixture.detectChanges();

    const from = query<HTMLInputElement>(fixture, '#rp-from');
    from.value = '2026-10-20';
    from.dispatchEvent(new Event('change'));
    // 20 Oct to today is a valid range, so it loads.
    flushRequests();
    fixture.detectChanges();
    const to = query<HTMLInputElement>(fixture, '#rp-to');
    to.value = '2026-10-10';
    to.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    http.expectNone((r) => r.url.includes('/admin/reports/'));
    expect(query(fixture, '#rp-range-error').textContent).toContain(
      'The start date is after the end date. Pick a start date on or before 10 Oct 2026.',
    );
    expect(to.getAttribute('aria-invalid')).toBe('true');
    expect(to.getAttribute('min')).toBe('2026-10-20');
  });

  it('gives every chart a text alternative: a label and a table of the values', () => {
    fixture.detectChanges();
    flushRequests();
    fixture.detectChanges();

    const charts = Array.from(element(fixture).querySelectorAll('[role="img"]'));
    expect(charts.length).toBe(3);
    for (const chart of charts) {
      expect(chart.getAttribute('aria-label')).toMatch(/chart of parcels|chart of delivered/);
    }
    const trendTable = query(fixture, '#trend-table');
    expect(trendTable.classList).toContain('visually-hidden');
    const rows = Array.from(trendTable.querySelectorAll('tbody tr')).map((r) =>
      Array.from(r.children)
        .map((cell) => cell.textContent?.trim())
        .join(' '),
    );
    expect(rows).toContain('20 Nov 2026 12 10');
    expect(rows).toContain('21 Nov 2026 13 10');
    expect(query(fixture, '#zones-table').textContent).toContain('LKR 4,000.00');

    const toggle = buttonByText(fixture, 'Show the figures as a table');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(trendTable.classList).not.toContain('visually-hidden');
  });

  it('shows an empty state per chart panel when nothing happened on any day', () => {
    fixture.detectChanges();
    flushRequests(mockSummary, [], mockCouriers, []);
    fixture.detectChanges();

    const empties = Array.from(element(fixture).querySelectorAll('.panel app-empty-state')).map((e) =>
      e.textContent?.trim(),
    );
    expect(empties.length).toBe(3);
    expect(empties.every((text) => text?.startsWith('No deliveries in this period.'))).toBeTrue();
  });

  it('uses the account and zone names for administrators instead of the placeholders the report sends', () => {
    signIn(http, 'ADMIN');
    fixture.detectChanges();
    http
      .expectOne((r) => r.url.endsWith('/admin/users'))
      .flush({ content: [{ id: 'c9', fullName: 'Ruwan Silva', email: 'r@x.lk', phone: null, avatarUrl: null, role: 'COURIER' }], page: 0, size: 200, totalElements: 1, totalPages: 1 });
    http
      .expectOne((r) => r.url.endsWith('/admin/zones'))
      .flush({ items: [{ id: 'z9', code: 'KANDY', name: 'Kandy' }], page: 0, size: 100, totalElements: 1 });
    flushRequests(
      mockSummary,
      mockDaily,
      [{ ...mockCouriers[0], courierId: 'c9', courierName: 'Courier-a0000000' }, { ...mockCouriers[1], courierName: 'Courier-b1111111' }],
      [{ ...mockZones[0], zoneId: 'z9', zoneName: 'Zone-03c010cd' }, { ...mockZones[1], zoneName: 'Zone-aacdc56e' }],
    );
    fixture.detectChanges();

    const text = element(fixture).textContent ?? '';
    expect(text).toContain('Ruwan Silva');
    expect(text).toContain('Unnamed rider 1');
    expect(text).toContain('Kandy');
    expect(text).toContain('Unnamed zone 1');
    expect(text).not.toContain('Courier-');
    expect(text).not.toContain('Zone-');
  });
});

describe('rangeProblem', () => {
  it('accepts a range inside the last year', () => {
    expect(rangeProblem('2026-11-01', '2026-11-30', '2026-12-05')).toBeNull();
  });

  it('names the fix for each mistake', () => {
    expect(rangeProblem('', '2026-11-30', '2026-12-05')).toBe('Pick both a start date and an end date.');
    expect(rangeProblem('2026-11-01', '2026-12-06', '2026-12-05')).toBe(
      'Pick an end date on or before today, 5 Dec 2026.',
    );
    expect(rangeProblem('2025-01-01', '2026-12-01', '2026-12-05')).toBe('Pick a range of one year or less.');
  });
});
