package lk.swiftdrop.dispatch.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.UUID;
import lk.swiftdrop.dispatch.config.AppProperties;
import lk.swiftdrop.dispatch.config.RabbitConfig;
import lk.swiftdrop.dispatch.domain.CourierWorkload;
import lk.swiftdrop.dispatch.dto.CourierWorkloadResponse;
import lk.swiftdrop.dispatch.repository.CourierWorkloadRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Consumes courier.availability.changed events ({@code data: {courierId, available, zoneId?}}) from the Courier
 * service to update the local workload table. The listener acknowledges automatically when this method returns; a
 * failure is retried a few times and then dead-lettered to {@code dispatch.courier.q.dlq} (see application.yml).
 */
@Service
public class CourierAvailabilityConsumer {

    private static final Logger log = LoggerFactory.getLogger(CourierAvailabilityConsumer.class);

    private final CourierWorkloadRepository workloadRepository;
    private final SseEmitterService sseEmitterService;
    private final ObjectMapper objectMapper;
    private final int defaultMaxActive;

    public CourierAvailabilityConsumer(CourierWorkloadRepository workloadRepository,
                                     SseEmitterService sseEmitterService,
                                     ObjectMapper objectMapper,
                                     AppProperties properties) {
        this.workloadRepository = workloadRepository;
        this.sseEmitterService = sseEmitterService;
        this.objectMapper = objectMapper;
        this.defaultMaxActive = properties.dispatch() != null ? properties.dispatch().maxActivePerCourier() : 8;
    }

    @RabbitListener(queues = RabbitConfig.COURIER_QUEUE)
    @Transactional
    public void handleCourierAvailabilityChanged(Message message) {
        JsonNode root = EventEnvelopes.read(objectMapper, message.getBody());
        // Handle both flat event and envelope structure {data: {...}}; unknown fields are ignored
        JsonNode data = EventEnvelopes.data(root);

        UUID courierId = EventEnvelopes.requiredUuid(data, "courierId");
        JsonNode availableNode = data.get("available");
        if (availableNode == null || !availableNode.isBoolean()) {
            throw new AmqpRejectAndDontRequeueException("The message has no boolean 'available'");
        }
        boolean available = availableNode.booleanValue();
        UUID zoneId = EventEnvelopes.optionalUuid(data, "zoneId");

        CourierWorkload workload = workloadRepository.findByIdForUpdate(courierId)
                .orElseGet(() -> new CourierWorkload(courierId, zoneId, 0, defaultMaxActive, available, null));

        if (zoneId != null) {
            workload.setZoneId(zoneId);
        }

        // Dispatch owns the number of active deliveries: an event only changes it when it reports one itself
        int activeDeliveries = workload.getActiveDeliveries();
        JsonNode reported = data.get("activeDeliveries");
        if (reported != null && reported.canConvertToInt()) {
            activeDeliveries = reported.asInt();

            // Specification requirement: an event older than the last assignment to that courier never lowers the count
            Instant eventTime = occurredAt(root, data);
            if (workload.getLastAssignedAt() != null && eventTime != null
                    && eventTime.isBefore(workload.getLastAssignedAt())
                    && activeDeliveries < workload.getActiveDeliveries()) {
                log.info("Ignoring lower activeDeliveries from stale event (occurredAt {} is before lastAssignedAt {})",
                        eventTime, workload.getLastAssignedAt());
                activeDeliveries = workload.getActiveDeliveries();
            }
        }

        workload.updateStatus(available, activeDeliveries);
        CourierWorkload saved = workloadRepository.save(workload);

        log.info("Updated courier workload from event: courierId={}, available={}, activeDeliveries={}",
                courierId, available, saved.getActiveDeliveries());

        // Broadcast real-time change to all open Dispatcher Consoles
        sseEmitterService.broadcast("workload.changed", CourierWorkloadResponse.from(saved));
    }

    private static Instant occurredAt(JsonNode root, JsonNode data) {
        JsonNode value = root.has("occurredAt") ? root.get("occurredAt") : data.get("occurredAt");
        if (value == null || value.isNull()) {
            return null;
        }
        try {
            return Instant.parse(value.asText());
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
