package lk.swiftdrop.courier.service;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import lk.swiftdrop.courier.common.*;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.dto.LocationReportRequest;
import lk.swiftdrop.courier.event.LocationEventPublisher;
import lk.swiftdrop.courier.repository.CourierProfileRepository;
import lk.swiftdrop.courier.security.CurrentUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CourierLocationService {
    private final CourierProfileRepository profiles;
    private final CourierProfileProvisioner provisioner;
    private final LocationEventPublisher publisher;
    private final Clock clock;
    public CourierLocationService(CourierProfileRepository profiles, CourierProfileProvisioner provisioner,
                                  LocationEventPublisher publisher, Clock clock) {
        this.profiles = profiles; this.provisioner = provisioner; this.publisher = publisher; this.clock = clock;
    }

    @Transactional
    public void report(CurrentUser user, LocationReportRequest request) {
        var profile = profiles.findForLocationUpdate(user.userId()).or(() -> provision(user))
                .orElseThrow(() -> new NotFoundException("Courier profile not found"));
        Instant now = clock.instant();
        if (profile.getLastLocationReportAt() != null && now.isBefore(profile.getLastLocationReportAt().plusSeconds(10))) {
            throw new ApiException(ErrorCode.RATE_LIMITED, "Wait at least 10 seconds between location reports");
        }
        publisher.publish(user.userId(), request, now);
        profile.recordLocationReport(now);
    }

    /** A courier's first GPS report: the profile is created, then locked like any other. */
    private Optional<CourierProfile> provision(CurrentUser user) {
        provisioner.ensureProfile(user);
        return profiles.findForLocationUpdate(user.userId());
    }
}
