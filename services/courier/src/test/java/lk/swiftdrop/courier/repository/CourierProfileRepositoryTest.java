package lk.swiftdrop.courier.repository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.domain.VehicleType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DataJpaTest
@ActiveProfiles("test")
class CourierProfileRepositoryTest {

    @Autowired
    private CourierProfileRepository repository;

    @Test
    @DisplayName("should save and find profile by courierId")
    void shouldSaveAndFindProfile() {
        UUID courierId = UUID.randomUUID();
        CourierProfile profile = CourierProfile.createNew(
                courierId,
                "Kamal Silva",
                "+94771234567",
                VehicleType.BIKE,
                "WP BCD-1234",
                8,
                null,
                Instant.now()
        );

        repository.save(profile);

        Optional<CourierProfile> found = repository.findByCourierId(courierId);
        assertThat(found).isPresent();
        assertThat(found.get().getFullName()).isEqualTo("Kamal Silva");
        assertThat(found.get().getPhone()).isEqualTo("+94771234567");
        assertThat(found.get().getVehicleType()).isEqualTo(VehicleType.BIKE);
        assertThat(found.get().isAvailable()).isTrue();
        assertThat(found.get().getActiveDeliveries()).isEqualTo(0);
        assertThat(found.get().getMaxActiveDeliveries()).isEqualTo(8);

        assertThat(repository.existsByCourierId(courierId)).isTrue();
        assertThat(repository.existsByCourierId(UUID.randomUUID())).isFalse();
    }
    @Autowired private jakarta.persistence.EntityManager entityManager;

    @Test void locationThrottleTimestampSurvivesReloadAndLockedLookup() {
        UUID id = UUID.randomUUID();
        Instant now = Instant.parse("2026-11-18T00:00:00Z");
        repository.saveAndFlush(CourierProfile.createNew(id, "Test", "", VehicleType.BIKE, "", 8, null, now));
        entityManager.clear();
        CourierProfile locked = repository.findForLocationUpdate(id).orElseThrow();
        assertThat(locked.getLastLocationReportAt()).isNull();
        locked.recordLocationReport(now);
        entityManager.flush(); entityManager.clear();
        assertThat(repository.findForLocationUpdate(id).orElseThrow().getLastLocationReportAt()).isEqualTo(now);
    }

    @Test
    @DisplayName("a profile saved as new fails when the row exists, while a plain save silently updates it")
    void savingAsNewDoesNotOverwriteAProfileThatAConcurrentRequestCreatedFirst() {
        UUID id = UUID.randomUUID();
        Instant now = Instant.parse("2026-11-18T00:00:00Z");
        repository.saveAndFlush(CourierProfile.createNew(id, "First", null, null, null, 8, null, now));
        entityManager.clear(); // the row is stored; this persistence context knows nothing about it, like a second request

        // the merge of a plain save finds the row and updates it: both requests would think they created the profile
        repository.saveAndFlush(CourierProfile.createNew(id, "Merged", null, null, null, 8, null, now));
        entityManager.clear();
        assertThat(repository.findByCourierId(id).orElseThrow().getFullName()).isEqualTo("Merged");

        // saved as new it is an INSERT, so the loser of the race gets an exception and writes no event
        assertThatThrownBy(() -> repository.saveAndFlush(
                CourierProfile.createNew(id, "Loser", null, null, null, 8, null, now).asNewProfile()))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("a stored or loaded profile is no longer saved as new")
    void aStoredProfileIsNotNewAnyMore() {
        UUID id = UUID.randomUUID();
        Instant now = Instant.parse("2026-11-18T00:00:00Z");
        CourierProfile profile = CourierProfile.createNew(id, "Test", null, null, null, 8, null, now).asNewProfile();
        assertThat(profile.isNew()).isTrue();

        repository.saveAndFlush(profile);
        assertThat(profile.isNew()).isFalse();
        entityManager.clear();
        assertThat(repository.findByCourierId(id).orElseThrow().isNew()).isFalse();
        assertThat(repository.findByCourierId(id).orElseThrow().getId()).isEqualTo(id);
    }

}
