package com.swiftdrop.reporting.event;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.swiftdrop.reporting.common.CorrelationIdFilter;
import com.swiftdrop.reporting.config.RabbitMqConfig;
import com.swiftdrop.reporting.dto.EventEnvelope;
import com.swiftdrop.reporting.service.EventHandlerService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * RabbitMQ consumer for reporting.q.
 *
 * Implements:
 * 1. Envelope validation: invalid JSON or missing fields -> reject without requeue (to the DLQ).
 * 2. Correlation ID tracking in MDC.
 * 3. Delegation to EventHandlerService (runs in one DB transaction).
 * 4. Acknowledgement by the listener container: a message is acked when this method returns.
 * 5. Retries: when processing throws, the container's retry interceptor ({@link RabbitMqConfig#retryInterceptor})
 *    calls this method again with exponential back-off, at most {@code reporting.retry.max-attempts} times in
 *    total (also for a status event that arrived before parcel.created), and then rejects the message without
 *    requeue, which sends it to reporting.dlq.
 */
@Component
public class ReportingEventConsumer {

    private static final Logger log = LoggerFactory.getLogger(ReportingEventConsumer.class);

    private final ObjectMapper objectMapper;
    private final EventHandlerService eventHandlerService;

    public ReportingEventConsumer(ObjectMapper objectMapper, EventHandlerService eventHandlerService) {
        this.objectMapper = objectMapper;
        this.eventHandlerService = eventHandlerService;
    }

    @RabbitListener(queues = "${reporting.queues.main:reporting.q}", containerFactory = RabbitMqConfig.LISTENER_FACTORY)
    public void onMessage(Message message) {
        EventEnvelope envelope = parse(message);

        // Propagate correlationId to MDC
        String correlationId = envelope.correlationId();
        if (correlationId != null && !correlationId.isBlank()) {
            MDC.put(CorrelationIdFilter.CORRELATION_ID_MDC_KEY, correlationId);
        } else {
            MDC.put(CorrelationIdFilter.CORRELATION_ID_MDC_KEY, UUID.randomUUID().toString());
        }

        try {
            eventHandlerService.handle(envelope);
        } catch (RuntimeException ex) {
            log.warn("Error processing event {} ({}): {}", envelope.eventId(), envelope.eventType(), ex.toString());
            throw ex;
        } finally {
            MDC.remove(CorrelationIdFilter.CORRELATION_ID_MDC_KEY);
        }
    }

    private EventEnvelope parse(Message message) {
        EventEnvelope envelope;
        try {
            envelope = objectMapper.readValue(message.getBody(), EventEnvelope.class);
        } catch (Exception ex) {
            log.warn("Failed to parse event message JSON, rejecting without requeue to DLQ: {}", ex.getMessage());
            throw new AmqpRejectAndDontRequeueException("Malformed event", ex);
        }
        if (envelope == null || !envelope.isValid()) {
            log.warn("Invalid event envelope received (missing required fields), rejecting without requeue to DLQ");
            throw new AmqpRejectAndDontRequeueException("Invalid event envelope");
        }
        return envelope;
    }
}
