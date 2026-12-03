package lk.swiftdrop.parcel.event;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import lk.swiftdrop.parcel.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Publishes the outbox to the {@code swiftdrop.events} exchange. An event counts as sent only when the broker has
 * confirmed it (publisher confirms, {@code spring.rabbitmq.publisher-confirm-type=correlated}): a nack, a missing
 * confirm or a lost connection leave the row pending, so the next run sends it again. Delivery is at least once;
 * consumers deduplicate on the event id.
 */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "swiftdrop.rabbit.relay.enabled", havingValue = "true", matchIfMissing = true)
public class OutboxRelay {

    private static final Logger log = LoggerFactory.getLogger(OutboxRelay.class);

    private final OutboxRepository repository;
    private final RabbitTemplate rabbitTemplate;
    private final AppProperties properties;
    private final Clock clock;

    public OutboxRelay(OutboxRepository repository, RabbitTemplate rabbitTemplate, AppProperties properties,
            Clock clock) {
        this.repository = repository;
        this.rabbitTemplate = rabbitTemplate;
        this.properties = properties;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${swiftdrop.rabbit.outbox-poll-interval-ms:1000}")
    @Transactional
    public void publishPendingEvents() {
        List<OutboxEvent> pending = repository.findPendingEvents(PageRequest.of(0, 50));
        if (pending.isEmpty()) {
            return;
        }

        String exchange = properties.rabbit().exchange();
        for (OutboxEvent event : pending) {
            try {
                publishAndAwaitConfirm(exchange, event);

                event.markPublished(clock.instant());
                repository.save(event);
            } catch (AmqpException e) {
                log.warn("Failed to publish outbox event {}: {}", event.getEventId(), e.getMessage());
                event.markFailed(e.getMessage());
                repository.save(event);
                break; // Stop batch on broker error
            }
        }
    }

    private void publishAndAwaitConfirm(String exchange, OutboxEvent event) {
        MessageProperties msgProps = new MessageProperties();
        msgProps.setContentType(MessageProperties.CONTENT_TYPE_JSON);
        msgProps.setContentEncoding(StandardCharsets.UTF_8.name());
        msgProps.setDeliveryMode(MessageDeliveryMode.PERSISTENT);
        msgProps.setMessageId(event.getEventId().toString());
        Message message = new Message(event.getPayload().getBytes(StandardCharsets.UTF_8), msgProps);

        CorrelationData correlation = new CorrelationData(event.getEventId().toString());
        rabbitTemplate.send(exchange, event.getEventType(), message, correlation);

        long timeoutMs = properties.rabbit().confirmTimeoutMs();
        try {
            CorrelationData.Confirm confirm = correlation.getFuture().get(timeoutMs, TimeUnit.MILLISECONDS);
            if (!confirm.isAck()) {
                throw new AmqpException("Broker rejected the message: " + confirm.getReason());
            }
        } catch (TimeoutException e) {
            throw new AmqpException("No publisher confirm within " + timeoutMs + " ms");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AmqpException("Interrupted while waiting for the publisher confirm");
        } catch (ExecutionException e) {
            throw new AmqpException("Publisher confirm failed: " + e.getCause(), e);
        }
    }
}
