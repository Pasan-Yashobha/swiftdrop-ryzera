package lk.swiftdrop.identity.event;

import java.time.Clock;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Deletes published outbox events once they are old enough that no redelivery can still need them. Runs on the
 * schedule enabled by {@code SchedulingConfig}, which the test profile switches off.
 */
@Component
public class OutboxCleanup {

    static final Duration RETENTION = Duration.ofDays(7);

    private static final Logger log = LoggerFactory.getLogger(OutboxCleanup.class);

    private final OutboxRepository outbox;
    private final Clock clock;

    OutboxCleanup(OutboxRepository outbox, Clock clock) {
        this.outbox = outbox;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${swiftdrop.outbox.cleanup-interval-ms:3600000}", initialDelay = 60_000)
    @Transactional
    public void purge() {
        int removed = outbox.deletePublishedBefore(clock.instant().minus(RETENTION));
        if (removed > 0) {
            log.info("Retention: removed {} published outbox event(s)", removed);
        }
    }
}
