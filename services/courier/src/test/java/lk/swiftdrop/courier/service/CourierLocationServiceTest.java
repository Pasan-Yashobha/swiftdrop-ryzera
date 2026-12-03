package lk.swiftdrop.courier.service;

import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import lk.swiftdrop.courier.common.*;
import lk.swiftdrop.courier.domain.*;
import lk.swiftdrop.courier.dto.LocationReportRequest;
import lk.swiftdrop.courier.event.LocationEventPublisher;
import lk.swiftdrop.courier.repository.CourierProfileRepository;
import lk.swiftdrop.courier.security.CurrentUser;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class CourierLocationServiceTest {
    final Instant now = Instant.parse("2026-11-18T00:00:00Z");
    final UUID id = UUID.randomUUID();
    final CourierProfileRepository profiles = mock(CourierProfileRepository.class);
    final CourierProfileProvisioner provisioner = mock(CourierProfileProvisioner.class);
    final LocationEventPublisher publisher = mock(LocationEventPublisher.class);
    final CourierLocationService service = new CourierLocationService(profiles, provisioner, publisher, Clock.fixed(now, ZoneOffset.UTC));
    final CourierProfile profile = new CourierProfile(id, "Test", "", VehicleType.BIKE, "", true, 0, 8, null, now);
    final LocationReportRequest request = new LocationReportRequest(BigDecimal.ONE, BigDecimal.TEN, now);
    final CurrentUser courier = new CurrentUser(id, Set.of("COURIER"), "Test");

    @Test void recordsSuccessfulReportAndBlocksImmediateDuplicate() {
        when(profiles.findForLocationUpdate(id)).thenReturn(Optional.of(profile));
        service.report(courier, request);
        assertThat(profile.getLastLocationReportAt()).isEqualTo(now);
        assertThatThrownBy(() -> service.report(courier, request)).isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException)e).code()).isEqualTo(ErrorCode.RATE_LIMITED);
        verify(publisher, times(1)).publish(id, request, now);
        verifyNoInteractions(provisioner);
    }
    @Test void permitsReportAtTenSecondBoundary() {
        profile.recordLocationReport(now.minusSeconds(10));
        when(profiles.findForLocationUpdate(id)).thenReturn(Optional.of(profile));
        service.report(courier, request); verify(publisher).publish(id, request, now);
    }
    @Test void firstReportOfANewCourierCreatesTheProfileInsteadOfFailing() {
        when(profiles.findForLocationUpdate(id)).thenReturn(Optional.empty()).thenReturn(Optional.of(profile));
        when(provisioner.ensureProfile(courier)).thenReturn(true);
        service.report(courier, request);
        verify(provisioner).ensureProfile(courier);
        verify(publisher).publish(id, request, now);
        assertThat(profile.getLastLocationReportAt()).isEqualTo(now);
    }
    @Test void missingProfileOfSomeoneWhoIsNoCourierDoesNotPublish() {
        when(profiles.findForLocationUpdate(id)).thenReturn(Optional.empty());
        CurrentUser admin = new CurrentUser(id, Set.of("ADMIN"), "Admin");
        assertThatThrownBy(() -> service.report(admin, request)).isInstanceOf(NotFoundException.class);
        verify(provisioner).ensureProfile(admin);
        verifyNoInteractions(publisher);
    }
    @Test void failedPublishDoesNotRecordSuccess() {
        when(profiles.findForLocationUpdate(id)).thenReturn(Optional.of(profile));
        doThrow(new ApiException(ErrorCode.SERVICE_UNAVAILABLE, "failed")).when(publisher).publish(id, request, now);
        assertThatThrownBy(() -> service.report(courier, request)).isInstanceOf(ApiException.class);
        assertThat(profile.getLastLocationReportAt()).isNull();
    }
}
