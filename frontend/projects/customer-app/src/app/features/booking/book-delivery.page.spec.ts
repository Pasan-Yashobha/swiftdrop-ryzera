import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ParcelApi } from '../../core/api/parcel.api';
import { PricingApi } from '../../core/api/pricing.api';
import { CustomerParcelDetail } from '../../core/models/parcel.model';
import { PricingEstimateResponse, PricingZone } from '../../core/models/pricing.model';
import { BookDeliveryPage } from './book-delivery.page';

describe('BookDeliveryPage', () => {
  let component: BookDeliveryPage;
  let fixture: ComponentFixture<BookDeliveryPage>;
  let pricingApiSpy: jasmine.SpyObj<PricingApi>;
  let parcelApiSpy: jasmine.SpyObj<ParcelApi>;

  const mockZones: PricingZone[] = [
    { id: 'z1', code: 'COLOMBO', name: 'Colombo' },
    { id: 'z2', code: 'KANDY', name: 'Kandy' },
  ];

  const mockQuote: PricingEstimateResponse = {
    quoteId: 'e2b34a91-4cf1-4560-8f92-5dbce299b830',
    rateCardId: 'rc-101',
    originZone: 'COLOMBO',
    destinationZone: 'KANDY',
    strategyUsed: 'STANDARD',
    currency: 'LKR',
    amounts: {
      baseAmount: 300,
      weightAmount: 200,
      sizeAmount: 50,
      expressAmount: 0,
      discountAmount: 55,
      totalAmount: 495,
    },
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    promoCode: 'SAVE10',
  };

  const mockCreatedParcel: CustomerParcelDetail = {
    id: 'b6f2b48e-28b3-4613-8ad8-3f5f3e9b1101',
    trackingNumber: 'SD260001001',
    status: 'CREATED',
    recipient: { name: 'Kasun Jayawardena', phone: '+94771234567', email: 'kasun@example.com' },
    pickup: { addressLine: '12 Galle Rd', city: 'Colombo 03', postalCode: '00300' },
    dropoff: { addressLine: '45 Temple St', city: 'Kandy', postalCode: '20000' },
    weightKg: 2.5,
    size: 'MEDIUM',
    deliveryType: 'STANDARD',
    description: 'Electronics',
    notes: 'Handle with care',
    pricing: {
      quoteId: mockQuote.quoteId,
      baseAmount: 300,
      weightAmount: 200,
      sizeAmount: 50,
      expressAmount: 0,
      discountAmount: 55,
      totalFee: 495,
      currency: 'LKR',
    },
    courierId: null,
    failureReason: null,
    deliveredAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    history: [],
  };

  beforeEach(async () => {
    pricingApiSpy = jasmine.createSpyObj('PricingApi', ['getZones', 'estimate']);
    parcelApiSpy = jasmine.createSpyObj('ParcelApi', ['create']);

    pricingApiSpy.getZones.and.returnValue(of(mockZones));

    await TestBed.configureTestingModule({
      imports: [BookDeliveryPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PricingApi, useValue: pricingApiSpy },
        { provide: ParcelApi, useValue: parcelApiSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BookDeliveryPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('loads dynamic zones on initialization', () => {
    expect(pricingApiSpy.getZones).toHaveBeenCalled();
    expect(component['zones']().length).toBe(2);
    expect(component['originZone']()).toBe('COLOMBO');
    expect(component['destinationZone']()).toBe('KANDY');
  });

  it('validates booking required fields correctly', () => {
    expect(component['canConfirmBooking']()).toBeFalse();

    // Populate required fields
    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('+94771234567');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['weightKg'].set(2.5);

    expect(component['isRecipientValid']()).toBeTrue();
    expect(component['isPickupValid']()).toBeTrue();
    expect(component['isDropoffValid']()).toBeTrue();
    expect(component['isWeightValid']()).toBeTrue();
    expect(component['canRequestEstimate']()).toBeTrue();

    // Still false because no quote has been accepted yet
    expect(component['canConfirmBooking']()).toBeFalse();
  });

  it('requests price estimate and updates currentQuote', () => {
    pricingApiSpy.estimate.and.returnValue(of(mockQuote));

    component['originZone'].set('COLOMBO');
    component['destinationZone'].set('KANDY');
    component['weightKg'].set(2.5);
    component['size'].set('MEDIUM');
    component['deliveryType'].set('STANDARD');
    component['promoCode'].set('SAVE10');

    component['onRequestEstimate']();

    expect(pricingApiSpy.estimate).toHaveBeenCalledWith({
      originZone: 'COLOMBO',
      destinationZone: 'KANDY',
      weightKg: 2.5,
      sizeClass: 'MEDIUM',
      deliveryType: 'STANDARD',
      promoCode: 'SAVE10',
    });
    expect(component['currentQuote']()).toEqual(mockQuote);
    expect(component['isQuoteExpired']()).toBeFalse();
  });

  it('invalidates existing quote when any pricing-relevant field changes', () => {
    component['currentQuote'].set(mockQuote);
    expect(component['currentQuote']()).not.toBeNull();

    // Change weight
    component['onWeightChange']('5.0');
    expect(component['currentQuote']()).toBeNull();

    // Restore quote and change delivery type
    component['currentQuote'].set(mockQuote);
    component['onDeliveryTypeChange']('EXPRESS');
    expect(component['currentQuote']()).toBeNull();

    // Restore quote and change origin zone
    component['currentQuote'].set(mockQuote);
    component['onOriginZoneChange']('GALLE');
    expect(component['currentQuote']()).toBeNull();
  });

  it('prevents confirmation when quote is expired', () => {
    const expiredQuote: PricingEstimateResponse = {
      ...mockQuote,
      expiresAt: new Date(Date.now() - 60000).toISOString(), // 1 minute in past
    };
    component['currentQuote'].set(expiredQuote);
    expect(component['isQuoteExpired']()).toBeTrue();
    expect(component['canConfirmBooking']()).toBeFalse();
  });

  it('submits booking with quoteId and displays confirmed parcel details', () => {
    parcelApiSpy.create.and.returnValue(of(mockCreatedParcel));

    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('+94771234567');
    component['recipientEmail'].set('kasun@example.com');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['weightKg'].set(2.5);
    component['size'].set('MEDIUM');
    component['deliveryType'].set('STANDARD');
    component['description'].set('Electronics');
    component['notes'].set('Handle with care');
    component['currentQuote'].set(mockQuote);

    expect(component['canConfirmBooking']()).toBeTrue();

    component['onConfirmBooking']();

    expect(parcelApiSpy.create).toHaveBeenCalledWith(
      {
        recipient: {
          name: 'Kasun Jayawardena',
          phone: '+94771234567',
          email: 'kasun@example.com',
        },
        pickup: {
          addressLine: '12 Galle Rd',
          city: 'Colombo 03',
          postalCode: null,
        },
        dropoff: {
          addressLine: '45 Temple St',
          city: 'Kandy',
          postalCode: null,
        },
        weightKg: 2.5,
        size: 'MEDIUM',
        deliveryType: 'STANDARD',
        description: 'Electronics',
        notes: 'Handle with care',
        quoteId: mockQuote.quoteId,
      },
      jasmine.stringMatching(/^[0-9a-f-]{36}$/)
    );

    expect(component['bookedParcel']()).toEqual(mockCreatedParcel);
    // Duplicate submission prevention: quote is cleared
    expect(component['currentQuote']()).toBeNull();
  });

  it('reuses the same idempotency key when retrying identical booking attempt after error', () => {
    const error503 = new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' });
    parcelApiSpy.create.and.returnValue(throwError(() => error503));

    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('+94771234567');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['currentQuote'].set(mockQuote);

    // First attempt fails with 503
    component['onConfirmBooking']();
    expect(parcelApiSpy.create).toHaveBeenCalledTimes(1);
    const firstCallKey = parcelApiSpy.create.calls.argsFor(0)[1];
    expect(firstCallKey).toMatch(/^[0-9a-f-]{36}$/);

    // Second attempt (user retries without changing payload) succeeds
    parcelApiSpy.create.and.returnValue(of(mockCreatedParcel));
    component['onConfirmBooking']();
    expect(parcelApiSpy.create).toHaveBeenCalledTimes(2);
    const secondCallKey = parcelApiSpy.create.calls.argsFor(1)[1];

    expect(secondCallKey).toBe(firstCallKey);
  });

  it('generates a new idempotency key when booking request payload changes', () => {
    const error503 = new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' });
    parcelApiSpy.create.and.returnValue(throwError(() => error503));

    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('+94771234567');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['currentQuote'].set(mockQuote);

    component['onConfirmBooking']();
    const firstCallKey = parcelApiSpy.create.calls.argsFor(0)[1];

    // Change notes
    component['notes'].set('Fragile items inside');
    component['onConfirmBooking']();
    const secondCallKey = parcelApiSpy.create.calls.argsFor(1)[1];

    expect(secondCallKey).not.toBe(firstCallKey);
  });

  it('handles 409 IDEMPOTENCY_KEY_IN_USE error with an in-progress message', () => {
    const inUseError = new HttpErrorResponse({
      status: 409,
      error: { code: 'IDEMPOTENCY_KEY_IN_USE', message: 'In progress' },
    });
    parcelApiSpy.create.and.returnValue(throwError(() => inUseError));

    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('+94771234567');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['currentQuote'].set(mockQuote);

    component['onConfirmBooking']();

    expect(component['bookingError']()).toContain('currently being processed');
  });

  it('handles 422 IDEMPOTENCY_KEY_REUSED error by resetting attempt and displaying conflict message', () => {
    const reusedError = new HttpErrorResponse({
      status: 422,
      error: { code: 'IDEMPOTENCY_KEY_REUSED', message: 'Reused key' },
    });
    parcelApiSpy.create.and.returnValue(throwError(() => reusedError));

    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('+94771234567');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['currentQuote'].set(mockQuote);

    component['onConfirmBooking']();

    expect(component['bookingError']()).toContain('booking attempt conflict occurred');
  });

  it('handles 409/410 quote conflicts by clearing quote and showing recalculation message', () => {
    const conflictError = new HttpErrorResponse({
      status: 409,
      error: { message: 'Quote already accepted' },
    });
    parcelApiSpy.create.and.returnValue(throwError(() => conflictError));

    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('+94771234567');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['currentQuote'].set(mockQuote);

    component['onConfirmBooking']();

    expect(component['currentQuote']()).toBeNull();
    expect(component['bookingError']()).toContain('expired or has already been accepted');
    expect(component['submitting']()).toBeFalse();
  });
  it('lists zones by name only, never by code', () => {
    const options = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLOptionElement>('#origin-zone option'),
    ).map((o) => o.textContent?.trim());
    expect(options).toEqual(['Choose an area', 'Colombo', 'Kandy']);
  });

  it('shows the price as a receipt with its expiry time and never the quote id', () => {
    component['weightKg'].set(2.5);
    component['currentQuote'].set(mockQuote);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).querySelector('.booking__aside')!.textContent ?? '';
    expect(text).toContain('LKR 495.00');
    expect(text).toContain('Valid until');
    expect(text).not.toContain(mockQuote.quoteId);
  });

  it('keeps what was typed in the weight field while parsing the number', () => {
    component['onWeightChange']('2.');
    expect(component['weightText']()).toBe('2.');
    expect(component['weightKg']()).toBe(2);
    component['onWeightChange']('25');
    expect(component['isWeightValid']()).toBeFalse();
  });

  it('accepts a phone number typed with spaces and sends it without them', () => {
    parcelApiSpy.create.and.returnValue(of(mockCreatedParcel));
    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('077 123 4567');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['currentQuote'].set(mockQuote);

    expect(component['isPhoneValid']()).toBeTrue();
    component['onConfirmBooking']();
    expect(parcelApiSpy.create.calls.mostRecent().args[0].recipient.phone).toBe('0771234567');
  });

  it('does not move to the review step while details are missing', () => {
    component['currentQuote'].set(mockQuote);
    component['goToReview'](new Event('submit'));
    fixture.detectChanges();

    expect(component['step']()).toBe('details');
    expect(fixture.nativeElement.textContent).toContain('Some details are missing');
    expect(fixture.nativeElement.textContent).toContain('Enter the house number and street where the rider collects.');
  });

  it('moves to the review step once details and a price are ready, then books from there', () => {
    parcelApiSpy.create.and.returnValue(of(mockCreatedParcel));
    component['recipientName'].set('Kasun Jayawardena');
    component['recipientPhone'].set('+94771234567');
    component['pickupAddress'].set('12 Galle Rd');
    component['pickupCity'].set('Colombo 03');
    component['dropoffAddress'].set('45 Temple St');
    component['dropoffCity'].set('Kandy');
    component['weightKg'].set(2.5);
    component['currentQuote'].set(mockQuote);

    component['goToReview']();
    fixture.detectChanges();
    expect(component['step']()).toBe('review');
    expect(fixture.nativeElement.querySelector('h1').textContent).toContain('Check and book');

    const book = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Book delivery',
    );
    book!.click();
    fixture.detectChanges();

    expect(parcelApiSpy.create).toHaveBeenCalled();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Booking confirmed');
    expect(text).toContain('SD260001001');
    expect(text).toContain('LKR 495.00');
    expect(text).not.toContain('CREATED');
  });
});

describe('BookDeliveryPage prefilled from the landing page', () => {
  it('applies the route, weight and service from the query parameters', async () => {
    const pricingApiSpy = jasmine.createSpyObj<PricingApi>('PricingApi', ['getZones', 'estimate']);
    pricingApiSpy.getZones.and.returnValue(
      of([
        { id: 'z1', code: 'COLOMBO', name: 'Colombo' },
        { id: 'z2', code: 'KANDY', name: 'Kandy' },
        { id: 'z3', code: 'GALLE', name: 'Galle' },
      ]),
    );
    await TestBed.configureTestingModule({
      imports: [BookDeliveryPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PricingApi, useValue: pricingApiSpy },
        { provide: ParcelApi, useValue: jasmine.createSpyObj<ParcelApi>('ParcelApi', ['create']) },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({ from: 'Galle', to: 'colombo', weight: '3.5', service: 'EXPRESS' }),
            },
          },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(BookDeliveryPage);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component['originZone']()).toBe('GALLE');
    expect(component['destinationZone']()).toBe('COLOMBO');
    expect(component['weightKg']()).toBe(3.5);
    expect(component['weightText']()).toBe('3.5');
    expect(component['deliveryType']()).toBe('EXPRESS');
    expect(component['prefilled']()).toBeTrue();
  });
});
