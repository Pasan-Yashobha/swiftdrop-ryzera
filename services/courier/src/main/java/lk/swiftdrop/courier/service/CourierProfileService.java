package lk.swiftdrop.courier.service;

import java.time.Clock;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import lk.swiftdrop.courier.common.NotFoundException;
import lk.swiftdrop.courier.config.AppProperties;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.dto.CourierProfileResponse;
import lk.swiftdrop.courier.dto.UpdateProfileRequest;
import lk.swiftdrop.courier.event.OutboxService;
import lk.swiftdrop.courier.repository.CourierProfileRepository;
import lk.swiftdrop.courier.security.CurrentUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CourierProfileService {

    private static final Logger log = LoggerFactory.getLogger(CourierProfileService.class);

    private final CourierProfileRepository profileRepository;
    private final CourierProfileProvisioner provisioner;
    private final OutboxService outbox;
    private final AppProperties properties;
    private final Clock clock;

    public CourierProfileService(CourierProfileRepository profileRepository,
                                 CourierProfileProvisioner provisioner,
                                 OutboxService outbox,
                                 AppProperties properties,
                                 Clock clock) {
        this.profileRepository = profileRepository;
        this.provisioner = provisioner;
        this.outbox = outbox;
        this.properties = properties;
        this.clock = clock;
    }

    /** The profile of the caller; a courier who has none yet gets it created from the access token. */
    @Transactional
    public CourierProfileResponse getProfile(CurrentUser user) {
        Objects.requireNonNull(user, "user must not be null");
        return CourierProfileResponse.from(findOrProvision(user));
    }

    @Transactional
    public CourierProfileResponse updateProfile(UUID courierId, UpdateProfileRequest request) {
        Objects.requireNonNull(courierId, "courierId must not be null");
        Objects.requireNonNull(request, "request must not be null");

        Instant now = clock.instant();
        int defaultMaxActive = properties.courier() != null ? properties.courier().defaultMaxActive() : 8;

        Optional<CourierProfile> found = profileRepository.findByCourierId(courierId);
        UUID previousZoneId = found.map(CourierProfile::getAssignedZoneId).orElse(null);
        CourierProfile profile = found
                .map(existing -> {
                    existing.updateDetails(
                            request.fullName(),
                            request.phone(),
                            request.vehicleType(),
                            request.vehiclePlate(),
                            request.assignedZoneId(),
                            now
                    );
                    log.info("Updated existing courier profile for {}", courierId);
                    return existing;
                })
                .orElseGet(() -> {
                    log.info("Creating new courier profile for {}", courierId);
                    return CourierProfile.createNew(
                            courierId,
                            request.fullName(),
                            request.phone(),
                            request.vehicleType(),
                            request.vehiclePlate(),
                            defaultMaxActive,
                            request.assignedZoneId(),
                            now
                    );
                });

        CourierProfile saved = profileRepository.save(profile);
        if (found.isEmpty() || !Objects.equals(previousZoneId, saved.getAssignedZoneId())) {
            outbox.availabilityChanged(saved);
        }
        return CourierProfileResponse.from(saved);
    }

    /**
     * Sets the availability of the caller (creating the profile on first use) and tells Dispatch with a
     * {@code courier.availability.changed} event, written to the outbox in the same transaction.
     */
    @Transactional
    public CourierProfileResponse updateAvailability(CurrentUser user, boolean available) {
        Objects.requireNonNull(user, "user must not be null");

        CourierProfile profile = findOrProvision(user);
        profile.setAvailability(available, clock.instant());
        CourierProfile saved = profileRepository.save(profile);
        outbox.availabilityChanged(saved);

        log.info("Updated availability for courier {} to {}", user.userId(), available);
        return CourierProfileResponse.from(saved);
    }

    private CourierProfile findOrProvision(CurrentUser user) {
        UUID courierId = user.userId();
        return profileRepository.findByCourierId(courierId)
                .or(() -> {
                    provisioner.ensureProfile(user);
                    return profileRepository.findByCourierId(courierId);
                })
                .orElseThrow(() -> new NotFoundException("Courier profile not found for ID: " + courierId));
    }
}
