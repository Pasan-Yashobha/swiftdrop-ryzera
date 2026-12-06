import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { TrackingApi } from '../../core/api/tracking.api';
import { PublicTrackingResponse } from '../../core/models/tracking.model';
import { NOT_FOUND_MESSAGE, TrackParcelPage } from './track-parcel.page';

describe('TrackParcelPage', () => {
  let fixture: ComponentFixture<TrackParcelPage>;
  let trackingApiSpy: jasmine.SpyObj<TrackingApi>;
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  const response: PublicTrackingResponse = {
    trackingNumber: 'SD260916RNB0E',
    status: 'IN_TRANSIT',
    pickupCity: 'Colombo',
    dropoffCity: 'Kandy',
    createdAt: '2026-11-15T08:00:00Z',
    deliveredAt: null,
    milestones: [
      { status: 'CREATED', occurredAt: '2026-11-15T08:00:00Z', notes: null },
      { status: 'PICKED_UP', occurredAt: '2026-11-15T09:00:00Z', notes: null },
      { status: 'IN_TRANSIT', occurredAt: '2026-11-15T10:00:00Z', notes: 'Left the Colombo hub' },
    ],
  };

  beforeEach(async () => {
    trackingApiSpy = jasmine.createSpyObj<TrackingApi>('TrackingApi', ['track']);
    params = new BehaviorSubject(convertToParamMap({}));
    await TestBed.configureTestingModule({
      imports: [TrackParcelPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TrackingApi, useValue: trackingApiSpy },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: params.asObservable(), snapshot: { queryParamMap: convertToParamMap({}) } },
        },
      ],
    }).compileComponents();
    spyOn(TestBed.inject(Router), 'navigate').and.returnValue(Promise.resolve(true));
    fixture = TestBed.createComponent(TrackParcelPage);
    fixture.detectChanges();
  });

  it('has one labelled field with an example of the real tracking format', () => {
    const input = fixture.nativeElement.querySelector('#tracking-number-input') as HTMLInputElement;
    expect(fixture.nativeElement.querySelector('label[for="tracking-number-input"]').textContent).toContain('Tracking number');
    expect(input.placeholder).toBe('e.g. SD260916RNB0E');
    expect(input.getAttribute('autocapitalize')).toBe('characters');
    expect(fixture.nativeElement.textContent).not.toContain('Try sample');
  });

  it('tracks the number from the address and shows status, route and newest event first', () => {
    trackingApiSpy.track.and.returnValue(of(response));
    params.next(convertToParamMap({ trackingNo: 'sd260916rnb0e' }));
    fixture.detectChanges();

    expect(trackingApiSpy.track).toHaveBeenCalledWith('SD260916RNB0E');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.result .badge')?.textContent).toContain('In transit');
    expect(el.textContent).toContain('Colombo');
    expect(el.textContent).toContain('Kandy');
    const events = Array.from(el.querySelectorAll('.timeline__item strong')).map((n) => n.textContent?.trim());
    expect(events).toEqual(['In transit', 'Picked up', 'Booked']);
    expect(el.textContent).not.toContain('IN_TRANSIT');
  });

  it('says plainly when the parcel is not found', () => {
    trackingApiSpy.track.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    params.next(convertToParamMap({ trackingNo: 'SD000000NOPE0' }));
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('.alert--danger') as HTMLElement;
    expect(alert.textContent).toContain(NOT_FOUND_MESSAGE);
  });

  it('asks for a number instead of calling the API when the field is empty', () => {
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(trackingApiSpy.track).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Enter the tracking number');
  });
});
