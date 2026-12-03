package lk.swiftdrop.courier.service;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lk.swiftdrop.courier.common.NotFoundException;
import lk.swiftdrop.courier.config.AppProperties;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.domain.VehicleType;
import lk.swiftdrop.courier.dto.CourierProfileResponse;
import lk.swiftdrop.courier.dto.UpdateProfileRequest;
import lk.swiftdrop.courier.event.OutboxService;
import lk.swiftdrop.courier.repository.CourierProfileRepository;
import lk.swiftdrop.courier.security.CurrentUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CourierProfileServiceTest {

    @Mock
    private CourierProfileRepository profileRepository;
    @Mock
    private CourierProfileProvisioner provisioner;
    @Mock
    private OutboxService outbox;

    private AppProperties properties;
    private final Clock clock = Clock.fixed(Instant.parse("2026-11-15T00:00:00Z"), ZoneOffset.UTC);
    private CourierProfileService profileService;

    private final UUID courierId = UUID.fromString("c0000001-0000-0000-0000-000000000001");
    private final UUID zoneId = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private final CurrentUser courier = new CurrentUser(courierId, Set.of("COURIER"), "Saman Perera");

    @BeforeEach
    void setUp() {
        properties = new AppProperties(
                new AppProperties.Courier(8, 4),
                new AppProperties.Integration("http://parcel:8080", "http://identity:8080", "test-token", true),
                new AppProperties.Security(null, "test-secret", null),
                new AppProperties.Storage("local", "target/test-storage", null, null, null),
                new AppProperties.Messaging("swiftdrop.events", "swiftdrop.dlx", "courier.assignments.q", "courier.assignments.dlq", "parcel.assigned", "parcel.reassigned")
        );
        profileService = new CourierProfileService(profileRepository, provisioner, outbox, properties, clock);
    }

    @Test
    @DisplayName("getProfile returns profile when exists")
    void shouldReturnProfileWhenExists() {
        CourierProfile existing = new CourierProfile(
                courierId, "Saman Perera", "+94771234567", VehicleType.BIKE,
                "WP BCD-1234", true, 2, 8, zoneId, clock.instant()
        );
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.of(existing));

        CourierProfileResponse response = profileService.getProfile(courier);

        assertThat(response.courierId()).isEqualTo(courierId);
        assertThat(response.fullName()).isEqualTo("Saman Perera");
        assertThat(response.phone()).isEqualTo("+94771234567");
        assertThat(response.vehicleType()).isEqualTo(VehicleType.BIKE);
        assertThat(response.isAvailable()).isTrue();
        assertThat(response.activeDeliveries()).isEqualTo(2);
        assertThat(response.maxActiveDeliveries()).isEqualTo(8);
        assertThat(response.assignedZoneId()).isEqualTo(zoneId);
        verifyNoInteractions(provisioner, outbox);
    }

    @Test
    @DisplayName("M-07: getProfile creates the profile of a new courier from the token instead of answering 404")
    void shouldCreateTheProfileOnFirstUse() {
        CourierProfile created = CourierProfile.createNew(courierId, "Saman Perera", null, null, null, 8, null,
                clock.instant());
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.empty()).thenReturn(Optional.of(created));
        when(provisioner.ensureProfile(courier)).thenReturn(true);

        CourierProfileResponse response = profileService.getProfile(courier);

        verify(provisioner).ensureProfile(courier);
        assertThat(response.courierId()).isEqualTo(courierId);
        assertThat(response.fullName()).isEqualTo("Saman Perera");
        assertThat(response.isAvailable()).isTrue();
        assertThat(response.activeDeliveries()).isZero();
        assertThat(response.maxActiveDeliveries()).isEqualTo(8);
    }

    @Test
    @DisplayName("getProfile throws NotFoundException for someone who is not a courier and has no profile")
    void shouldThrowNotFoundWhenThereIsNoProfileAndNoneCanBeCreated() {
        CurrentUser admin = new CurrentUser(courierId, Set.of("ADMIN"), "Admin");
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> profileService.getProfile(admin))
                .isInstanceOf(NotFoundException.class)
                .hasMessageContaining("Courier profile not found for ID: " + courierId);
    }

    @Test
    @DisplayName("updateProfile creates new profile if none exists and tells Dispatch about the new courier")
    void shouldCreateNewProfileWhenNoneExists() {
        UpdateProfileRequest request = new UpdateProfileRequest(
                "Nimal Silva", "+94719876543", VehicleType.VAN, "WP CA-5678", zoneId
        );
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.empty());
        when(profileRepository.save(any(CourierProfile.class))).thenAnswer(invocation -> invocation.getArgument(0));

        CourierProfileResponse response = profileService.updateProfile(courierId, request);

        assertThat(response.courierId()).isEqualTo(courierId);
        assertThat(response.fullName()).isEqualTo("Nimal Silva");
        assertThat(response.phone()).isEqualTo("+94719876543");
        assertThat(response.vehicleType()).isEqualTo(VehicleType.VAN);
        assertThat(response.vehiclePlate()).isEqualTo("WP CA-5678");
        assertThat(response.isAvailable()).isTrue();
        assertThat(response.activeDeliveries()).isEqualTo(0);
        assertThat(response.maxActiveDeliveries()).isEqualTo(8);
        verify(outbox).availabilityChanged(any(CourierProfile.class));
    }

    @Test
    @DisplayName("updateProfile updates editable fields and preserves system-managed active/max deliveries")
    void shouldUpdateEditableFieldsPreservingSystemManagedFields() {
        CourierProfile existing = new CourierProfile(
                courierId, "Old Name", "+94770000000", VehicleType.BIKE,
                "OLD-111", true, 3, 10, null, clock.instant().minusSeconds(3600)
        );
        UpdateProfileRequest request = new UpdateProfileRequest(
                "Updated Name", "+94779999999", VehicleType.THREE_WHEELER, "WP GH-9999", zoneId
        );
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.of(existing));
        when(profileRepository.save(any(CourierProfile.class))).thenAnswer(invocation -> invocation.getArgument(0));

        CourierProfileResponse response = profileService.updateProfile(courierId, request);

        assertThat(response.fullName()).isEqualTo("Updated Name");
        assertThat(response.phone()).isEqualTo("+94779999999");
        assertThat(response.vehicleType()).isEqualTo(VehicleType.THREE_WHEELER);
        assertThat(response.vehiclePlate()).isEqualTo("WP GH-9999");
        assertThat(response.assignedZoneId()).isEqualTo(zoneId);

        // System-managed fields MUST be preserved
        assertThat(response.activeDeliveries()).isEqualTo(3);
        assertThat(response.maxActiveDeliveries()).isEqualTo(10);

        // the zone changed (none -> zoneId), which Dispatch needs to know
        ArgumentCaptor<CourierProfile> announced = ArgumentCaptor.forClass(CourierProfile.class);
        verify(outbox).availabilityChanged(announced.capture());
        assertThat(announced.getValue().getAssignedZoneId()).isEqualTo(zoneId);
    }

    @Test
    @DisplayName("updateProfile does not publish an availability event when only the name, phone or vehicle change")
    void shouldNotPublishWhenTheZoneIsUnchanged() {
        CourierProfile existing = new CourierProfile(
                courierId, "Old Name", "+94770000000", VehicleType.BIKE,
                "OLD-111", true, 3, 10, zoneId, clock.instant().minusSeconds(3600)
        );
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.of(existing));
        when(profileRepository.save(any(CourierProfile.class))).thenAnswer(invocation -> invocation.getArgument(0));

        profileService.updateProfile(courierId, new UpdateProfileRequest(
                "Updated Name", "+94779999999", VehicleType.VAN, "WP GH-9999", zoneId));

        verify(outbox, never()).availabilityChanged(any());
    }

    @Test
    @DisplayName("updateAvailability toggles availability flag")
    void shouldUpdateAvailability() {
        CourierProfile existing = new CourierProfile(
                courierId, "Kasun Silva", "+94771112233", VehicleType.BIKE,
                "WP AB-1234", true, 0, 8, zoneId, clock.instant()
        );
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.of(existing));
        when(profileRepository.save(any(CourierProfile.class))).thenAnswer(invocation -> invocation.getArgument(0));

        CourierProfileResponse response = profileService.updateAvailability(courier, false);

        assertThat(response.isAvailable()).isFalse();

        ArgumentCaptor<CourierProfile> captor = ArgumentCaptor.forClass(CourierProfile.class);
        verify(profileRepository).save(captor.capture());
        assertThat(captor.getValue().isAvailable()).isFalse();
    }

    @Test
    @DisplayName("H-07: updateAvailability writes courier.availability.changed to the outbox with the new state")
    void shouldPublishTheAvailabilityChange() {
        CourierProfile existing = new CourierProfile(
                courierId, "Kasun Silva", "+94771112233", VehicleType.BIKE,
                "WP AB-1234", true, 0, 8, zoneId, clock.instant()
        );
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.of(existing));
        when(profileRepository.save(any(CourierProfile.class))).thenAnswer(invocation -> invocation.getArgument(0));

        profileService.updateAvailability(courier, false);

        ArgumentCaptor<CourierProfile> announced = ArgumentCaptor.forClass(CourierProfile.class);
        verify(outbox).availabilityChanged(announced.capture());
        assertThat(announced.getValue().getCourierId()).isEqualTo(courierId);
        assertThat(announced.getValue().isAvailable()).isFalse();
        assertThat(announced.getValue().getAssignedZoneId()).isEqualTo(zoneId);
    }

    @Test
    @DisplayName("M-07: updateAvailability of a new courier creates the profile first")
    void shouldCreateTheProfileBeforeSettingTheAvailability() {
        CourierProfile created = CourierProfile.createNew(courierId, "Saman Perera", null, null, null, 8, null,
                clock.instant());
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.empty()).thenReturn(Optional.of(created));
        when(profileRepository.save(any(CourierProfile.class))).thenAnswer(invocation -> invocation.getArgument(0));

        CourierProfileResponse response = profileService.updateAvailability(courier, false);

        verify(provisioner).ensureProfile(courier);
        assertThat(response.isAvailable()).isFalse();
        verify(outbox).availabilityChanged(created);
    }

    @Test
    @DisplayName("updateAvailability throws NotFoundException when there is no profile and none can be created")
    void shouldThrowNotFoundOnAvailabilityUpdateWhenNotExists() {
        CurrentUser admin = new CurrentUser(courierId, Set.of("ADMIN"), null);
        when(profileRepository.findByCourierId(courierId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> profileService.updateAvailability(admin, true))
                .isInstanceOf(NotFoundException.class);
        verify(outbox, never()).availabilityChanged(any());
    }
}
