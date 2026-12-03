package lk.swiftdrop.dispatch.service;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import lk.swiftdrop.dispatch.config.AppProperties;
import lk.swiftdrop.dispatch.config.RabbitConfig;
import lk.swiftdrop.dispatch.domain.OutboxEvent;
import lk.swiftdrop.dispatch.repository.OutboxEventRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Transactional outbox relay.
 * Periodically polls unpublished events from the outbox table and relays them to RabbitMQ. The stored JSON envelope is
 * the raw message body, and an event is only marked as sent after the broker has confirmed it (publisher confirms), so
 * a lost message is published again in the next cycle (delivery is at least once).
 */
@Service
public class OutboxRelay {

    private static final Logger log = LoggerFactory.getLogger(OutboxRelay.class);

    private final OutboxEventRepository outboxRepository;
    private final RabbitTemplate rabbitTemplate;
    private final long confirmTimeoutMs;

    public OutboxRelay(OutboxEventRepository outboxRepository, RabbitTemplate rabbitTemplate,
                       AppProperties properties) {
        this.outboxRepository = outboxRepository;
        this.rabbitTemplate = rabbitTemplate;
        this.confirmTimeoutMs = properties.dispatch() != null ? properties.dispatch().outboxConfirmTimeoutMs() : 5000;
    }

    @Scheduled(fixedDelayString = "${swiftdrop.outbox.poll-interval-ms:2000}")
    public void publishPendingEvents() {
        List<OutboxEvent> pending = outboxRepository.findTop50BySentAtIsNullOrderByCreatedAtAsc();
        if (pending.isEmpty()) {
            return;
        }

        log.debug("Found {} pending outbox event(s) to publish", pending.size());
        for (OutboxEvent event : pending) {
            try {
                publish(event);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                log.warn("Interrupted while publishing outbox event id={}", event.getId());
                break;
            } catch (Exception ex) {
                log.warn("Failed to publish outbox event id={}: {}. Will retry in next cycle",
                        event.getId(), ex.getMessage());
                break; // Stop batch and retry next cycle
            }
            event.markSent(Instant.now());
            outboxRepository.save(event);
            log.info("Relayed outbox event: id={}, type={}, aggregateId={}",
                    event.getId(), event.getEventType(), event.getAggregateId());
        }
    }

    /** Returns when the broker has confirmed the message. */
    private void publish(OutboxEvent event) throws InterruptedException {
        CorrelationData correlation = new CorrelationData(event.getId().toString());
        rabbitTemplate.send(RabbitConfig.TOPIC_EXCHANGE, event.getEventType(), toMessage(event), correlation);
        try {
            CorrelationData.Confirm confirm = correlation.getFuture().get(confirmTimeoutMs, TimeUnit.MILLISECONDS);
            if (!confirm.isAck()) {
                throw new AmqpException("The broker rejected the message: " + confirm.getReason());
            }
        } catch (TimeoutException e) {
            throw new AmqpException("No publisher confirm within " + confirmTimeoutMs + " ms");
        } catch (ExecutionException e) {
            throw new AmqpException("The publisher confirm failed: " + e.getCause(), e);
        }
    }

    private static Message toMessage(OutboxEvent event) {
        return MessageBuilder.withBody(event.getPayload().getBytes(StandardCharsets.UTF_8))
                .setContentType(MessageProperties.CONTENT_TYPE_JSON)
                .setContentEncoding(StandardCharsets.UTF_8.name())
                .setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                .setMessageId(event.getId().toString())
                .build();
    }
}
