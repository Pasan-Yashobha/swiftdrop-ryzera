import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, of, throwError } from 'rxjs';
import { DispatchApi } from '../../core/api/dispatch.api';
import { AppError } from '../../core/http/app-error';
import { Assignment, CourierWorkload, UnassignedParcel } from '../../core/models/dispatch.model';
import { FakeEventSource } from '../../core/testing/fake-event-source';
import { DispatchConsolePage } from './dispatch-console.page';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('DispatchConsolePage', () => {
  let component: DispatchConsolePage;
  let fixture: ComponentFixture<DispatchConsolePage>;
  let dispatchApi: jasmine.SpyObj<DispatchApi>;

  const mockParcels: UnassignedParcel[] = [
    {
      parcelId: '11111111-1111-1111-1111-111111111111',
      trackingNumber: 'SWD-TEST-1',
      pickupArea: 'Colombo Central',
      size: 'SMALL',
      weight: 1.5,
      createdAt: new Date().toISOString(),
    },
  ];

  const mockCouriers: CourierWorkload[] = [
    {
      courierId: 'c1111111-1111-1111-1111-111111111111',
      activeDeliveries: 2,
      maxActive: 8,
      available: true,
    },
    {
      courierId: 'c2222222-2222-2222-2222-222222222222',
      activeDeliveries: 0,
      maxActive: 8,
      available: false, // offline
    },
  ];

  const anAssignment = (overrides: Partial<Assignment> = {}): Assignment => ({
    assignmentId: 'a-1',
    parcelId: mockParcels[0].parcelId,
    courierId: mockCouriers[0].courierId,
    strategy: 'MANUAL',
    status: 'ACTIVE',
    assignedBy: 'dispatcher-1',
    assignedAt: new Date().toISOString(),
    ...overrides,
  });

  const refused = (status: number, code: string, message: string) =>
    throwError(() => new AppError(status, code, message));

  /** The text of the header's stream indicator. */
  const streamLabel = () =>
    (fixture.nativeElement as HTMLElement).querySelector('.dispatch__live-text')?.textContent?.trim();

  const pageText = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(async () => {
    FakeEventSource.reset();
    dispatchApi = jasmine.createSpyObj<DispatchApi>('DispatchApi', [
      'getUnassignedParcels',
      'getCourierWorkloads',
      'getAssignments',
      'assignManual',
      'autoAssign',
      'reassign',
      'requestStreamTicket',
      'createStream',
    ]);
    dispatchApi.getUnassignedParcels.and.returnValue(of(mockParcels));
    dispatchApi.getCourierWorkloads.and.returnValue(of(mockCouriers));
    dispatchApi.getAssignments.and.returnValue(of([]));
    dispatchApi.requestStreamTicket.and.returnValue(of({ ticket: 'ticket-1', expiresInSeconds: 60 }));
    dispatchApi.createStream.and.callFake((ticket: string) =>
      FakeEventSource.factory(`/api/v1/dispatch/stream?ticket=${ticket}`),
    );

    await TestBed.configureTestingModule({
      imports: [DispatchConsolePage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DispatchApi, useValue: dispatchApi },
      ],
    }).compileComponents();
  });

  function createPage(): void {
    fixture = TestBed.createComponent(DispatchConsolePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('should create the component', () => {
    createPage();

    expect(component).toBeTruthy();
  });

  it('should load unassigned parcels and courier workloads on init', () => {
    createPage();

    expect(dispatchApi.getUnassignedParcels).toHaveBeenCalled();
    expect(dispatchApi.getCourierWorkloads).toHaveBeenCalled();
    expect(component.unassignedParcels().length).toBe(1);
    expect(component.courierWorkloads().length).toBe(2);
  });

  it('should select parcel when clicked', () => {
    createPage();

    component.toggleParcelSelect(mockParcels[0]);
    expect(component.selectedParcel()?.parcelId).toBe(mockParcels[0].parcelId);

    // Toggle off
    component.toggleParcelSelect(mockParcels[0]);
    expect(component.selectedParcel()).toBeNull();
  });

  it('should show error when clicking an offline courier', () => {
    createPage();

    const offlineCourier = mockCouriers[1];
    component.onCourierCardClick(offlineCourier);
    expect(component.errorMessage()).toContain('off duty');
    expect(component.isAssignConfirmOpen()).toBeFalse();
  });

  it('describes workload in words and knows when a courier is full', () => {
    createPage();

    expect(component.workloadText(mockCouriers[0])).toBe('2 of 8 stops');
    expect(component.loadPercent(mockCouriers[0])).toBe(25);
    expect(component.isFull({ ...mockCouriers[0], activeDeliveries: 8 })).toBeTrue();
    expect(component.canTake(mockCouriers[1])).toBeFalse();
  });

  describe('when the backend cannot be reached', () => {
    it('shows the API error and no parcels when the waiting queue cannot be loaded', () => {
      dispatchApi.getUnassignedParcels.and.returnValue(
        refused(503, 'UPSTREAM_UNAVAILABLE', 'The parcel service is not answering.'),
      );

      createPage();

      expect(component.unassignedParcels()).toEqual([]);
      expect(component.loadError()).toContain('The parcel service is not answering.');
      expect(pageText()).toContain('The parcel service is not answering.');
      expect(pageText()).not.toContain('SWD-COL-0091');
    });

    it('shows no couriers instead of made-up ones when the workloads cannot be loaded', () => {
      dispatchApi.getCourierWorkloads.and.returnValue(
        refused(500, 'INTERNAL_ERROR', 'The dispatch service failed.'),
      );

      createPage();

      expect(component.courierWorkloads()).toEqual([]);
      expect(component.loadError()).toContain('The dispatch service failed.');
      expect(pageText()).not.toContain('Nuwan P.');
    });

    it('keeps the last good list while a refresh fails, and clears the error once it loads again', () => {
      createPage();
      dispatchApi.getUnassignedParcels.and.returnValue(refused(502, 'BAD_GATEWAY', 'Bad gateway.'));

      component.refreshParcels();

      expect(component.unassignedParcels()).toEqual(mockParcels);
      expect(component.loadError()).toContain('Bad gateway.');

      dispatchApi.getUnassignedParcels.and.returnValue(of(mockParcels));
      component.refreshParcels();

      expect(component.loadError()).toBeNull();
    });
  });

  describe('manual assignment', () => {
    beforeEach(() => {
      createPage();
      component.selectedParcel.set(mockParcels[0]);
      component.selectedCourier.set(mockCouriers[0]);
      component.isAssignConfirmOpen.set(true);
    });

    it('reports the assignment and refreshes the board when the API accepts it', () => {
      dispatchApi.assignManual.and.returnValue(of(anAssignment()));
      dispatchApi.getUnassignedParcels.calls.reset();

      component.confirmManualAssign();

      expect(component.successMessage()).toContain('SWD-TEST-1');
      expect(component.errorMessage()).toBeNull();
      expect(component.selectedParcel()).toBeNull();
      expect(component.isAssignConfirmOpen()).toBeFalse();
      expect(dispatchApi.getUnassignedParcels).toHaveBeenCalled();
    });

    it('shows the error the API returns and keeps the parcel in the queue when it refuses', () => {
      dispatchApi.assignManual.and.returnValue(
        refused(409, 'COURIER_AT_CAPACITY', 'The courier is already at full capacity.'),
      );
      // Nothing can re-read the board, so only what the error handler itself does is visible.
      dispatchApi.getUnassignedParcels.and.returnValue(NEVER);
      dispatchApi.getCourierWorkloads.and.returnValue(NEVER);

      component.confirmManualAssign();

      expect(component.errorMessage()).toContain('The courier is already at full capacity.');
      expect(component.errorMessage()).toContain('SWD-TEST-1');
      expect(component.successMessage()).toBeNull();
      expect(component.unassignedParcels()).toEqual(mockParcels);
      expect(component.courierWorkloads()[0].activeDeliveries).toBe(2);
      expect(component.selectedParcel()).toEqual(mockParcels[0]);
      expect(component.isAssignConfirmOpen()).toBeFalse();
      expect(component.isLoading()).toBeFalse();
    });

    it('never claims success when the backend is down', () => {
      dispatchApi.assignManual.and.returnValue(
        refused(0, 'NETWORK_ERROR', 'We could not reach SwiftDrop.'),
      );

      component.confirmManualAssign();
      fixture.detectChanges();

      expect(component.successMessage()).toBeNull();
      expect(pageText()).not.toContain('[Preview]');
      expect(pageText()).not.toContain('successfully assigned');
      expect(component.errorMessage()).toContain('We could not reach SwiftDrop.');
    });
  });

  describe('auto-assignment and reassignment failures', () => {
    beforeEach(() => createPage());

    it('shows the API message when auto-assignment is refused', () => {
      dispatchApi.autoAssign.and.returnValue(
        refused(422, 'NO_ELIGIBLE_COURIER', 'No courier can take these parcels.'),
      );

      component.confirmAutoAssign();

      expect(component.errorMessage()).toContain('No courier can take these parcels.');
      expect(component.successMessage()).toBeNull();
    });

    it('shows the API message when a reassignment is refused', () => {
      dispatchApi.reassign.and.returnValue(
        refused(409, 'PARCEL_ALREADY_ASSIGNED', 'The parcel was already reassigned.'),
      );
      component.openReassignModal(anAssignment());
      component.reassignNewCourierId.set('c3333333-3333-3333-3333-333333333333');
      component.reassignReason.set('vehicle breakdown');

      component.confirmReassign();

      expect(component.errorMessage()).toContain('The parcel was already reassigned.');
      expect(component.isReassignOpen()).toBeTrue();
    });
  });

  describe('on plain http, where crypto.randomUUID does not exist', () => {
    beforeEach(() => {
      // Shadow the prototype method on the instance, as in a non-secure (plain http) context.
      Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
      createPage();
    });

    afterEach(() => {
      delete (crypto as { randomUUID?: unknown }).randomUUID;
    });

    it('is really a context without crypto.randomUUID', () => {
      expect(typeof crypto.randomUUID).not.toBe('function');
    });

    it('still sends the manual assignment, with a generated idempotency key', () => {
      dispatchApi.assignManual.and.returnValue(of(anAssignment()));
      component.selectedParcel.set(mockParcels[0]);
      component.selectedCourier.set(mockCouriers[0]);

      component.confirmManualAssign();

      expect(dispatchApi.assignManual).toHaveBeenCalledWith(
        mockParcels[0].parcelId,
        mockCouriers[0].courierId,
        jasmine.stringMatching(UUID_V4),
      );
      expect(component.isLoading()).toBeFalse();
    });

    it('still sends the auto-assignment, with a generated idempotency key', () => {
      dispatchApi.autoAssign.and.returnValue(of({ assigned: [], skipped: [] }));

      component.confirmAutoAssign();

      expect(dispatchApi.autoAssign).toHaveBeenCalledWith(
        [mockParcels[0].parcelId],
        'LEAST_LOADED',
        jasmine.stringMatching(UUID_V4),
      );
      expect(component.isLoading()).toBeFalse();
    });
  });

  describe('live stream', () => {
    it('opens the stream with a ticket and says Live Sync only once it is really connected', () => {
      createPage();

      expect(dispatchApi.requestStreamTicket).toHaveBeenCalledTimes(1);
      expect(dispatchApi.createStream).toHaveBeenCalledOnceWith('ticket-1');
      expect(component.streamStatus()).toBe('connecting');
      expect(streamLabel()).toBe('Connecting');
      expect(streamLabel()).not.toBe('Live');

      FakeEventSource.latest().open();
      fixture.detectChanges();

      expect(component.streamStatus()).toBe('live');
      expect(streamLabel()).toBe('Live');
    });

    it('does not say Live Sync when no ticket can be obtained', fakeAsync(() => {
      dispatchApi.requestStreamTicket.and.returnValue(
        refused(403, 'FORBIDDEN', 'Dispatchers and admins only.'),
      );

      createPage();

      expect(dispatchApi.createStream).not.toHaveBeenCalled();
      expect(component.streamStatus()).toBe('reconnecting');
      expect(streamLabel()).toBe('Reconnecting');
      fixture.destroy();
    }));

    it('asks for a new ticket and opens a new stream after the stream drops', fakeAsync(() => {
      createPage();
      const first = FakeEventSource.latest();
      first.open();

      first.fail(true);
      fixture.detectChanges();

      expect(first.closed).toBeTrue();
      expect(component.streamStatus()).toBe('reconnecting');
      expect(streamLabel()).toBe('Reconnecting');
      expect(dispatchApi.requestStreamTicket).toHaveBeenCalledTimes(1);

      dispatchApi.requestStreamTicket.and.returnValue(of({ ticket: 'ticket-2', expiresInSeconds: 60 }));
      tick(2_000);

      expect(dispatchApi.requestStreamTicket).toHaveBeenCalledTimes(2);
      expect(dispatchApi.createStream).toHaveBeenCalledTimes(2);
      expect(dispatchApi.createStream.calls.mostRecent().args).toEqual(['ticket-2']);
      FakeEventSource.latest().open();
      fixture.detectChanges();
      expect(streamLabel()).toBe('Live');
      fixture.destroy();
    }));

    it('does not let the browser reuse the spent ticket: it closes the source itself even while it is retrying', () => {
      createPage();
      const source = FakeEventSource.latest();
      source.open();

      source.fail(false);

      expect(source.closed).toBeTrue();
      expect(component.streamStatus()).toBe('reconnecting');
    });

    it('says Offline after repeated failures, keeps trying, and recovers', fakeAsync(() => {
      createPage();
      FakeEventSource.latest().fail(true);
      fixture.detectChanges();
      expect(streamLabel()).toBe('Reconnecting');

      tick(2_000);
      FakeEventSource.latest().fail(true);
      expect(component.streamStatus()).toBe('reconnecting');

      tick(5_000);
      FakeEventSource.latest().fail(true);
      fixture.detectChanges();
      expect(component.streamStatus()).toBe('offline');
      expect(streamLabel()).toBe('Offline');

      tick(10_000);
      expect(dispatchApi.requestStreamTicket).toHaveBeenCalledTimes(4);
      FakeEventSource.latest().open();
      fixture.detectChanges();
      expect(streamLabel()).toBe('Live');
      fixture.destroy();
    }));

    it('reads the board again when the stream comes back, to catch what it missed', fakeAsync(() => {
      createPage();
      FakeEventSource.latest().open();
      FakeEventSource.latest().fail(true);
      tick(2_000);
      dispatchApi.getUnassignedParcels.calls.reset();
      dispatchApi.getAssignments.calls.reset();

      FakeEventSource.latest().open();

      expect(dispatchApi.getUnassignedParcels).toHaveBeenCalledTimes(1);
      expect(dispatchApi.getAssignments).toHaveBeenCalledTimes(1);
      fixture.destroy();
    }));

    it('ignores late events from a stream it already gave up on', fakeAsync(() => {
      createPage();
      const stale = FakeEventSource.latest();
      stale.fail(true);

      stale.open();

      expect(component.streamStatus()).toBe('reconnecting');
      fixture.destroy();
    }));

    it('refreshes the board when the server announces changes', () => {
      createPage();
      const source = FakeEventSource.latest();
      dispatchApi.getUnassignedParcels.calls.reset();
      dispatchApi.getCourierWorkloads.calls.reset();
      dispatchApi.getAssignments.calls.reset();

      source.emit('workload.changed');
      expect(dispatchApi.getCourierWorkloads).toHaveBeenCalledTimes(1);
      expect(dispatchApi.getUnassignedParcels).not.toHaveBeenCalled();

      source.emit('assignment.created');
      expect(dispatchApi.getUnassignedParcels).toHaveBeenCalledTimes(1);
      expect(dispatchApi.getAssignments).toHaveBeenCalledTimes(1);

      source.emit('assignment.reassigned');
      expect(dispatchApi.getAssignments).toHaveBeenCalledTimes(2);
    });

    it('closes the open stream when the page is left', () => {
      createPage();
      const source = FakeEventSource.latest();
      source.open();

      fixture.destroy();

      expect(source.closed).toBeTrue();
    });

    it('stops retrying once the page is gone', fakeAsync(() => {
      createPage();
      FakeEventSource.latest().fail(true);
      fixture.destroy();

      tick(60_000);

      expect(dispatchApi.requestStreamTicket).toHaveBeenCalledTimes(1);
    }));
  });
  describe('presentation', () => {
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

    it('has one h1 and a live summary in words', () => {
      createPage();
      const el = fixture.nativeElement as HTMLElement;

      expect(el.querySelectorAll('h1').length).toBe(1);
      expect(el.querySelector('h1')?.textContent?.trim()).toBe('Dispatch');
      expect(pageText()).toContain('1 parcel waiting, 1 courier on shift.');
    });

    it('names couriers and parcels without ids, enum names or ISO times', () => {
      dispatchApi.getAssignments.and.returnValue(
        of([
          anAssignment({
            status: 'REASSIGNED',
            reason: `Reassigned from ${mockCouriers[1].courierId}: bike broke down`,
            assignedAt: '2026-12-05T09:10:00Z',
          }),
        ]),
      );
      createPage();
      fixture.detectChanges();
      const text = pageText();

      expect(text).toContain('SWD-TEST-1');
      expect(text).toContain('Courier 1');
      expect(text).toContain('Moved from Courier 2: bike broke down');
      expect(text).toContain('2 of 8 stops');
      expect(text).toContain('Small, 1.5 kg');
      expect(text).not.toMatch(uuid);
      expect(text).not.toMatch(/[A-Z]+_[A-Z_]+/);
      expect(text).not.toContain('2026-12-05T');
    });

    it('shows the empty state when nothing is waiting', () => {
      dispatchApi.getUnassignedParcels.and.returnValue(of([]));
      createPage();

      expect(pageText()).toContain('Nothing is waiting for a courier.');
    });

    it('shows a panel error with a retry that loads the list again', () => {
      dispatchApi.getCourierWorkloads.and.returnValue(refused(500, 'INTERNAL_ERROR', 'Try again later.'));
      createPage();
      const el = fixture.nativeElement as HTMLElement;
      const retry = [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Try again',
      ) as HTMLButtonElement;
      expect(retry).toBeTruthy();

      dispatchApi.getCourierWorkloads.and.returnValue(of(mockCouriers));
      retry.click();
      fixture.detectChanges();

      expect(component.couriersError()).toBeNull();
      expect(pageText()).toContain('Courier 1');
    });

    it('labels the filters and keeps their placeholders and hints', () => {
      createPage();
      const el = fixture.nativeElement as HTMLElement;

      expect(el.querySelector('label[for="filter-area"]')?.textContent).toContain('Pick-up area');
      expect(el.querySelector('#filter-area')?.getAttribute('placeholder')).toBe('e.g. Colombo');
      expect(el.querySelector('label[for="filter-size"]')?.textContent).toContain('Parcel size');
    });

    it('assigns by keyboard and button: select the parcel, then "Assign here" opens the confirmation', () => {
      createPage();
      const el = fixture.nativeElement as HTMLElement;
      (el.querySelector('.dispatch__parcel-main') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(component.selectedParcel()).toEqual(mockParcels[0]);
      const assign = el.querySelector('.dispatch__assign') as HTMLButtonElement;
      expect(assign.disabled).toBeFalse();
      assign.click();
      fixture.detectChanges();

      expect(component.isAssignConfirmOpen()).toBeTrue();
      expect(component.selectedCourier()).toEqual(mockCouriers[0]);
    });

    it('opens the confirmation when a parcel is dropped on a courier who has room', () => {
      createPage();
      const drag = { preventDefault: () => undefined, dataTransfer: null } as unknown as DragEvent;
      component.onParcelDragStart(drag, mockParcels[0]);
      component.onCourierDrop(drag, mockCouriers[0]);

      expect(component.isAssignConfirmOpen()).toBeTrue();
    });

    it('asks before assigning everything automatically and says what happened', () => {
      dispatchApi.autoAssign.and.returnValue(
        of({ assigned: [], skipped: [{ parcelId: mockParcels[0].parcelId, reason: 'NO_ELIGIBLE_COURIER' }] }),
      );
      createPage();

      component.openAutoAssignDialog();
      fixture.detectChanges();
      expect(dispatchApi.autoAssign).not.toHaveBeenCalled();
      expect(pageText()).toContain('Assign all waiting parcels?');

      component.confirmAutoAssign();
      fixture.detectChanges();
      expect(component.successMessage()).toContain('0 parcels assigned automatically, 1 still waiting.');
      expect(component.skippedText(component.autoAssignResult()!.skipped[0])).toBe(
        'SWD-TEST-1: No eligible courier',
      );
    });

    it('asks for a courier and a reason before reassigning', () => {
      createPage();
      component.openReassignModal(anAssignment());

      component.confirmReassign();

      expect(dispatchApi.reassign).not.toHaveBeenCalled();
      expect(component.errorMessage()).toContain('Choose the courier');
    });
  });
});
