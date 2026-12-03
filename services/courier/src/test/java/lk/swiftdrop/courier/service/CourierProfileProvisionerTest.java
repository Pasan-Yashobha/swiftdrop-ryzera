package lk.swiftdrop.courier.service;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Set;
import java.util.UUID;
import lk.swiftdrop.courier.config.AppProperties;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.domain.VehicleType;
import lk.swiftdrop.courier.event.OutboxService;
import lk.swiftdrop.courier.repository.CourierProfileRepository;
import lk.swiftdrop.courier.security.CurrentUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** M-07: the profile of a courier is created on first use, once, from the token. */
class CourierProfileProvisionerTest {

    private final Instant now = Instant.parse("2026-11-18T05:30:00Z");
    private final UUID courierId = UUID.fromString("c0000001-0000-0000-0000-000000000001");

    private final CourierProfileRepository profiles = mock(CourierProfileRepository.class);
    private final OutboxService outbox = mock(OutboxService.class);
    private final PlatformTransactionManager transactionManager = mock(PlatformTransactionManager.class);
    private CourierProfileProvisioner provisioner;

    @BeforeEach
    void setUp() {
        AppProperties properties = new AppProperties(new AppProperties.Courier(6, 4), null, null, null, null);
        provisioner = new CourierProfileProvisioner(profiles, outbox, properties, Clock.fixed(now, ZoneOffset.UTC),
                transactionManager);
        when(profiles.saveAndFlush(any(CourierProfile.class))).thenAnswer(call -> call.getArgument(0));
    }

    @Test
    void createsTheProfileOfANewCourierFromTheToken() {
        when(profiles.existsByCourierId(courierId)).thenReturn(false);

        boolean created = provisioner.ensureProfile(new CurrentUser(courierId, Set.of("COURIER"), "Saman Perera"));

        assertThat(created).isTrue();
        ArgumentCaptor<CourierProfile> saved = ArgumentCaptor.forClass(CourierProfile.class);
        verify(profiles).saveAndFlush(saved.capture());
        CourierProfile profile = saved.getValue();
        assertThat(profile.getCourierId()).isEqualTo(courierId);
        assertThat(profile.getFullName()).isEqualTo("Saman Perera");
        assertThat(profile.isAvailable()).isTrue();
        assertThat(profile.getActiveDeliveries()).isZero();
        assertThat(profile.getMaxActiveDeliveries()).isEqualTo(6);
        assertThat(profile.getVehicleType()).isEqualTo(VehicleType.BIKE);
        assertThat(profile.getCreatedAt()).isEqualTo(now);
        // an INSERT, never a merge: a profile that a concurrent request committed first must make the save fail
        assertThat(profile.isNew()).isTrue();
        verify(outbox).availabilityChanged(profile);
    }

    @Test
    void theProfileIsCreatedInATransactionOfItsOwn() {
        when(profiles.existsByCourierId(courierId)).thenReturn(false);

        provisioner.ensureProfile(courierId, "Saman");

        ArgumentCaptor<TransactionDefinition> definition = ArgumentCaptor.forClass(TransactionDefinition.class);
        verify(transactionManager).getTransaction(definition.capture());
        assertThat(definition.getValue().getPropagationBehavior()).isEqualTo(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Test
    void anExistingProfileIsLeftAlone() {
        when(profiles.existsByCourierId(courierId)).thenReturn(true);

        assertThat(provisioner.ensureProfile(courierId, "Saman")).isFalse();

        verify(profiles, never()).saveAndFlush(any());
        verifyNoInteractions(outbox, transactionManager);
    }

    @Test
    void aProfileThatAppearedWhileTheTransactionWasStartingIsNotCreatedTwice() {
        when(profiles.existsByCourierId(courierId)).thenReturn(false).thenReturn(true);

        assertThat(provisioner.ensureProfile(courierId, "Saman")).isFalse();

        verify(profiles, never()).saveAndFlush(any());
        verifyNoInteractions(outbox);
    }

    @Test
    void losingARaceAgainstAConcurrentFirstRequestIsNotAnError() {
        when(profiles.existsByCourierId(courierId)).thenReturn(false);
        when(profiles.saveAndFlush(any(CourierProfile.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate key value violates unique constraint"));

        assertThat(provisioner.ensureProfile(courierId, "Saman")).isFalse();

        verifyNoInteractions(outbox);
    }

    @Test
    void anAdminOnTheCourierApiGetsNoCourierProfile() {
        assertThat(provisioner.ensureProfile(new CurrentUser(courierId, Set.of("ADMIN"), "Admin"))).isFalse();

        verifyNoInteractions(profiles, outbox, transactionManager);
    }

    @Test
    void theNameIsTrimmedCutToTheColumnLengthAndOptional() {
        when(profiles.existsByCourierId(courierId)).thenReturn(false);

        provisioner.ensureProfile(courierId, "  " + "n".repeat(150) + "  ");
        provisioner.ensureProfile(UUID.randomUUID(), "   ");
        provisioner.ensureProfile(UUID.randomUUID(), null);

        ArgumentCaptor<CourierProfile> saved = ArgumentCaptor.forClass(CourierProfile.class);
        verify(profiles, org.mockito.Mockito.times(3)).saveAndFlush(saved.capture());
        assertThat(saved.getAllValues().get(0).getFullName()).hasSize(CourierProfileProvisioner.FULL_NAME_MAX)
                .isEqualTo("n".repeat(100));
        assertThat(saved.getAllValues().get(1).getFullName()).isNull();
        assertThat(saved.getAllValues().get(2).getFullName()).isNull();
    }
}
