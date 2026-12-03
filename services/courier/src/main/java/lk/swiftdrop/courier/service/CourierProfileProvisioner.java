package lk.swiftdrop.courier.service;

import java.time.Clock;
import java.util.Objects;
import java.util.UUID;
import lk.swiftdrop.courier.config.AppProperties;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.event.OutboxService;
import lk.swiftdrop.courier.repository.CourierProfileRepository;
import lk.swiftdrop.courier.security.CurrentUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Creates the profile of a courier on first use. Nothing else creates profiles for couriers who never called
 * {@code PUT /profile}, and without a profile their availability, GPS reports and profile reads would all be
 * "not found".
 *
 * <p>The profile is built from the access token (id and {@code fullName}), starts available, and is announced to
 * Dispatch with a {@code courier.availability.changed} event, so that Dispatch knows the courier. Creation runs in
 * its own transaction: when two first requests of the same courier race, the loser's insert fails, which must
 * neither fail nor poison the caller's transaction, and both continue with the profile that was created.
 */
@Component
public class CourierProfileProvisioner {

    private static final Logger log = LoggerFactory.getLogger(CourierProfileProvisioner.class);

    static final int FULL_NAME_MAX = 100;

    private final CourierProfileRepository profiles;
    private final OutboxService outbox;
    private final AppProperties properties;
    private final Clock clock;
    private final TransactionTemplate newTransaction;

    public CourierProfileProvisioner(CourierProfileRepository profiles, OutboxService outbox,
                                     AppProperties properties, Clock clock,
                                     PlatformTransactionManager transactionManager) {
        this.profiles = profiles;
        this.outbox = outbox;
        this.properties = properties;
        this.clock = clock;
        this.newTransaction = new TransactionTemplate(transactionManager);
        this.newTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /**
     * Makes sure the caller has a courier profile. Only couriers get one: an admin who looks at the courier API is
     * not a courier and must not show up as one in Dispatch.
     *
     * @return true when this call created the profile
     */
    public boolean ensureProfile(CurrentUser user) {
        Objects.requireNonNull(user, "user must not be null");
        return user.isCourier() && ensureProfile(user.userId(), user.fullName());
    }

    /** @return true when this call created the profile */
    public boolean ensureProfile(UUID courierId, String fullName) {
        Objects.requireNonNull(courierId, "courierId must not be null");
        if (profiles.existsByCourierId(courierId)) {
            return false;
        }
        try {
            return Boolean.TRUE.equals(newTransaction.execute(status -> create(courierId, fullName)));
        } catch (DataIntegrityViolationException raced) {
            log.debug("The profile of courier {} was created by a concurrent request", courierId);
            return false;
        }
    }

    private boolean create(UUID courierId, String fullName) {
        if (profiles.existsByCourierId(courierId)) {
            return false;
        }
        int defaultMaxActive = properties.courier() != null ? properties.courier().defaultMaxActive() : 8;
        CourierProfile profile = profiles.saveAndFlush(CourierProfile.createNew(
                courierId, name(fullName), null, null, null, defaultMaxActive, null, clock.instant()).asNewProfile());
        outbox.availabilityChanged(profile);
        log.info("Created the courier profile of {} on first use", courierId);
        return true;
    }

    private static String name(String fullName) {
        if (fullName == null || fullName.isBlank()) {
            return null;
        }
        String trimmed = fullName.trim();
        return trimmed.length() <= FULL_NAME_MAX ? trimmed : trimmed.substring(0, FULL_NAME_MAX);
    }
}
