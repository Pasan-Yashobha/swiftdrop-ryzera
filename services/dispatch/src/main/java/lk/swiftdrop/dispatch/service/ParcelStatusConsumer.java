package lk.swiftdrop.dispatch.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.UUID;
import lk.swiftdrop.dispatch.config.RabbitConfig;
import lk.swiftdrop.dispatch.domain.AssignmentStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * Consumes the parcel events of the Parcel service that take a parcel out of the courier's hands (delivered, returned,
 * failed, rescheduled, cancelled) and closes the matching assignment, which releases the courier's capacity and makes a
 * rescheduled parcel dispatchable again. Only {@code parcelId} is read from {@code data}; unknown fields are ignored.
 * A failure is retried a few times and then dead-lettered to {@code dispatch.parcel.q.dlq} (see application.yml).
 */
@Service
public class ParcelStatusConsumer {

    private static final Logger log = LoggerFactory.getLogger(ParcelStatusConsumer.class);

    private record Outcome(AssignmentStatus status, String reason) {
    }

    private static final Map<String, Outcome> OUTCOMES = Map.of(
            RabbitConfig.ROUTING_KEY_PARCEL_DELIVERED, new Outcome(AssignmentStatus.COMPLETED, "Parcel delivered"),
            RabbitConfig.ROUTING_KEY_PARCEL_RETURNED, new Outcome(AssignmentStatus.COMPLETED, "Parcel returned"),
            RabbitConfig.ROUTING_KEY_PARCEL_FAILED, new Outcome(AssignmentStatus.COMPLETED, "Delivery failed"),
            RabbitConfig.ROUTING_KEY_PARCEL_RESCHEDULED, new Outcome(AssignmentStatus.CANCELLED, "Parcel rescheduled"),
            RabbitConfig.ROUTING_KEY_PARCEL_CANCELLED, new Outcome(AssignmentStatus.CANCELLED, "Parcel cancelled"));

    private final AssignmentService assignmentService;
    private final ObjectMapper objectMapper;

    public ParcelStatusConsumer(AssignmentService assignmentService, ObjectMapper objectMapper) {
        this.assignmentService = assignmentService;
        this.objectMapper = objectMapper;
    }

    @RabbitListener(queues = RabbitConfig.PARCEL_QUEUE)
    public void handleParcelEvent(Message message) {
        JsonNode root = EventEnvelopes.read(objectMapper, message.getBody());

        // The routing key is always the event type (docs/events/catalogue.md)
        String eventType = root.path("eventType").asText(null);
        if (!StringUtils.hasText(eventType)) {
            eventType = message.getMessageProperties().getReceivedRoutingKey();
        }
        Outcome outcome = eventType == null ? null : OUTCOMES.get(eventType);
        if (outcome == null) {
            log.debug("Ignoring {} event", eventType);
            return;
        }

        JsonNode data = EventEnvelopes.data(root);
        UUID parcelId = data.hasNonNull("parcelId")
                ? EventEnvelopes.requiredUuid(data, "parcelId")
                : EventEnvelopes.requiredUuid(root, "aggregateId");

        boolean closed = assignmentService.closeActiveAssignment(parcelId, outcome.status(), outcome.reason());
        log.debug("{} for parcel {}: {}", eventType, parcelId, closed ? "assignment closed" : "no active assignment");
    }
}
