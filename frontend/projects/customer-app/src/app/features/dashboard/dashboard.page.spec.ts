import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ParcelApi } from '../../core/api/parcel.api';
import { AuthService } from '../../core/auth/auth.service';
import { AuthUser } from '../../core/models/auth.model';
import { CustomerParcelSummary } from '../../core/models/parcel.model';
import { DashboardPage, greetingFor } from './dashboard.page';

describe('DashboardPage', () => {
  let fixture: ComponentFixture<DashboardPage>;
  let parcelApiSpy: jasmine.SpyObj<ParcelApi>;

  const parcel = (over: Partial<CustomerParcelSummary>): CustomerParcelSummary => ({
    id: 'p-1',
    trackingNumber: 'SD260001001',
    status: 'IN_TRANSIT',
    recipientName: 'Kasun Jayawardena',
    pickupCity: 'Colombo',
    dropoffCity: 'Kandy',
    weightKg: 2.5,
    size: 'MEDIUM',
    totalFee: 1240,
    currency: 'LKR',
    createdAt: '2026-11-15T08:00:00Z',
    deliveredAt: null,
    ...over,
  });

  async function setup(list: () => ReturnType<ParcelApi['list']>): Promise<void> {
    parcelApiSpy = jasmine.createSpyObj<ParcelApi>('ParcelApi', ['list']);
    parcelApiSpy.list.and.callFake(list);
    const user = signal<AuthUser | null>({ id: 'u', email: 'n@example.com', fullName: 'Nimali Perera', role: 'CUSTOMER' });
    await TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ParcelApi, useValue: parcelApiSpy },
        { provide: AuthService, useValue: { user } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
  }

  it('greets the customer by first name', async () => {
    await setup(() => of({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }));
    expect(fixture.nativeElement.querySelector('h1').textContent).toContain('Nimali');
    expect(fixture.nativeElement.querySelector('h1').textContent).not.toContain('Perera');
  });

  it('shows an empty state with a booking button when there are no deliveries', async () => {
    await setup(() => of({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }));
    const empty = fixture.nativeElement.querySelector('.empty') as HTMLElement;
    expect(empty.textContent).toContain('No deliveries yet');
    expect(empty.querySelector('a[href="/book"]')).toBeTruthy();
  });

  it('shows active deliveries with progress and recent ones in a stacked table', async () => {
    await setup(() =>
      of({
        content: [parcel({}), parcel({ id: 'p-2', trackingNumber: 'SD260001002', status: 'DELIVERED' })],
        page: 0,
        size: 20,
        totalElements: 2,
        totalPages: 1,
      }),
    );
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.delivery').length).toBe(1);
    expect(el.querySelector('.progress-steps .is-current')?.textContent).toContain('In transit');
    expect(el.querySelectorAll('table.table--stacked tbody tr').length).toBe(2);
    expect(el.textContent).toContain('1,240.00');
    expect(el.textContent).not.toContain('IN_TRANSIT');
  });

  it('shows an error with a retry button', async () => {
    await setup(() => throwError(() => new HttpErrorResponse({ status: 500 })));
    const alert = fixture.nativeElement.querySelector('.alert--danger') as HTMLElement;
    expect(alert.textContent).toContain('We could not load your deliveries');
    parcelApiSpy.list.and.returnValue(of({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }));
    (alert.querySelector('button') as HTMLButtonElement).click();
    expect(parcelApiSpy.list).toHaveBeenCalledTimes(2);
  });

  it('picks a greeting for the time of day', () => {
    expect(greetingFor(new Date(2026, 0, 1, 9))).toBe('Good morning');
    expect(greetingFor(new Date(2026, 0, 1, 14))).toBe('Good afternoon');
    expect(greetingFor(new Date(2026, 0, 1, 20))).toBe('Good evening');
  });
});
