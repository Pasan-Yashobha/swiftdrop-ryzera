package lk.swiftdrop.courier.event;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import lk.swiftdrop.courier.common.CorrelationIdFilter;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.domain.OutboxEvent;
import lk.swiftdrop.courier.repository.OutboxEventRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Writes the events of this service to the transactional outbox (table {@code outbox_events}) in the transaction of
 * the change that caused them; the {@link OutboxRelay} publishes them to RabbitMQ afterwards. The envelope is the
 * standard one of docs/events/envelope.schema.json.
 */
@Service
public class OutboxService {

    public static final String PRODUCER = "courier-service";
    public static final String AVAILABILITY_CHANGED = "courier.availability.changed";

    private final OutboxEventRepository repository;
    private final ObjectMapper mapper;
    private final Clock clock;

    public OutboxService(OutboxEventRepository repository, ObjectMapper mapper, Clock clock) {
        this.repository = repository;
        this.mapper = mapper;
        this.clock = clock;
    }

    /**
     * {@code courier.availability.changed}: data {@code courierId, available, zoneId?} (the zone only when the
     * courier has one), aggregate id = the courier id.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void availabilityChanged(CourierProfile profile) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("courierId", profile.getCourierId().toString());
        data.put("available", profile.isAvailable());
        if (profile.getAssignedZoneId() != null) {
            data.put("zoneId", profile.getAssignedZoneId().toString());
        }
        record(AVAILABILITY_CHANGED, profile.getCourierId().toString(), data);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void record(String eventType, String aggregateId, Map<String, Object> data) {
        Instant now = clock.instant();
        String eventId = UUID.randomUUID().toString();
        Map<String, Object> envelope = new LinkedHashMap<>();
        envelope.put("eventId", eventId);
        envelope.put("eventType", eventType);
        envelope.put("version", 1);
        envelope.put("occurredAt", now.toString());
        envelope.put("producer", PRODUCER);
        envelope.put("correlationId", CorrelationIdFilter.currentOrNew());
        envelope.put("aggregateId", aggregateId);
        envelope.put("data", data);
        try {
            repository.save(new OutboxEvent(UUID.randomUUID(), eventId, eventType, aggregateId,
                    mapper.writeValueAsString(envelope), now));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Event " + eventType + " cannot be serialised", e);
        }
    }
}
