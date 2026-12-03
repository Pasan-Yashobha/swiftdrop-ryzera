package lk.swiftdrop.courier.event;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.concurrent.TimeUnit;
import lk.swiftdrop.courier.config.AppProperties;
import lk.swiftdrop.courier.domain.OutboxEvent;
import lk.swiftdrop.courier.repository.OutboxEventRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Publishes the events of the outbox to the {@code swiftdrop.events} exchange, oldest first. An event is marked as
 * sent only after the broker confirmed it and did not return it as unroutable; until then it is tried again in the
 * next round, and the events behind it wait, so that the order of the events is kept. Delivery is at least once:
 * consumers ignore an event id they have seen.
 */
@Component
@ConditionalOnProperty(name = "swiftdrop.outbox.relay-enabled", havingValue = "true", matchIfMissing = true)
public class OutboxRelay {

    private static final Logger log = LoggerFactory.getLogger(OutboxRelay.class);

    private final OutboxEventRepository repository;
    private final RabbitTemplate template;
    private final String exchange;
    private final Clock clock;
    private final long confirmTimeoutMs;

    @Autowired
    public OutboxRelay(OutboxEventRepository repository, ConnectionFactory connectionFactory,
                       AppProperties properties, Clock clock,
                       @Value("${swiftdrop.outbox.confirm-timeout-ms:5000}") long confirmTimeoutMs) {
        this(repository, mandatoryTemplate(connectionFactory),
                properties.messaging() == null ? "swiftdrop.events" : properties.messaging().exchange(),
                clock, confirmTimeoutMs);
    }

    OutboxRelay(OutboxEventRepository repository, RabbitTemplate template, String exchange, Clock clock,
                long confirmTimeoutMs) {
        this.repository = repository;
        this.template = template;
        this.exchange = exchange;
        this.clock = clock;
        this.confirmTimeoutMs = confirmTimeoutMs;
    }

    private static RabbitTemplate mandatoryTemplate(ConnectionFactory connectionFactory) {
        RabbitTemplate template = new RabbitTemplate(connectionFactory);
        template.setMandatory(true);
        return template;
    }

    @Scheduled(fixedDelayString = "${swiftdrop.outbox.poll-interval-ms:1000}")
    public void publishPending() {
        for (OutboxEvent event : repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()) {
            if (!publish(event)) {
                return;
            }
            event.markSent(clock.instant());
            repository.save(event);
            log.info("Published outbox event {} ({})", event.getEventId(), event.getEventType());
        }
    }

    private boolean publish(OutboxEvent event) {
        CorrelationData confirmation = new CorrelationData(event.getEventId());
        try {
            MessageProperties properties = new MessageProperties();
            properties.setContentType(MessageProperties.CONTENT_TYPE_JSON);
            properties.setContentEncoding(StandardCharsets.UTF_8.name());
            properties.setDeliveryMode(MessageDeliveryMode.PERSISTENT);
            properties.setMessageId(event.getEventId());
            template.send(exchange, event.getEventType(),
                    new Message(event.getPayload().getBytes(StandardCharsets.UTF_8), properties), confirmation);
            CorrelationData.Confirm confirm = confirmation.getFuture().get(confirmTimeoutMs, TimeUnit.MILLISECONDS);
            if (!confirm.isAck()) {
                log.warn("The broker did not accept outbox event {} ({}); trying again", event.getEventId(),
                        event.getEventType());
                return false;
            }
            if (confirmation.getReturned() != null) {
                log.warn("Outbox event {} ({}) is not routed to any queue; trying again", event.getEventId(),
                        event.getEventType());
                return false;
            }
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        } catch (Exception e) {
            log.warn("Outbox event {} ({}) could not be published, trying again: {}", event.getEventId(),
                    event.getEventType(), e.toString());
            return false;
        }
    }
}
