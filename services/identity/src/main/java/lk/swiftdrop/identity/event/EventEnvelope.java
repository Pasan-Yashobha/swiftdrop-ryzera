package lk.swiftdrop.identity.event;

import java.time.Instant;
import java.util.Map;

/**
 * JSON envelope shared by all SwiftDrop events (docs/events/envelope.schema.json). Events carry identifiers only,
 * never contact details.
 */
public record EventEnvelope(
        String eventId,
        String eventType,
        int version,
        Instant occurredAt,
        String producer,
        String correlationId,
        String aggregateId,
        Map<String, Object> data) {

    public static final String PRODUCER = "identity-service";
    public static final int CURRENT_VERSION = 1;
}
