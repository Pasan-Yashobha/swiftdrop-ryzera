package lk.swiftdrop.parcel.event;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import lk.swiftdrop.parcel.config.AppProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.amqp.rabbit.core.RabbitAdmin;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.RabbitMQContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * The outbox relay against a real RabbitMQ: an event is marked as sent only after the broker's publisher confirm
 * (which needs {@code spring.rabbitmq.publisher-confirm-type=correlated} from application.yml), and a message the broker
 * cannot take stays in the outbox.
 */
@SpringBootTest
@ActiveProfiles("test")
@Testcontainers
class OutboxRelayBrokerTest {

    private static final String QUEUE = "parcel.relay.broker.test.q";

    @Container
    static final RabbitMQContainer RABBIT = new RabbitMQContainer("rabbitmq:3.13-management-alpine");

    @DynamicPropertySource
    static void broker(DynamicPropertyRegistry registry) {
        registry.add("spring.rabbitmq.host", RABBIT::getHost);
        registry.add("spring.rabbitmq.port", RABBIT::getAmqpPort);
        registry.add("spring.rabbitmq.username", RABBIT::getAdminUsername);
        registry.add("spring.rabbitmq.password", RABBIT::getAdminPassword);
    }

    @Autowired private OutboxRelay relay;
    @Autowired private OutboxRepository outbox;
    @Autowired private RabbitTemplate rabbit;
    @Autowired private RabbitAdmin admin;
    @Autowired private TopicExchange eventsExchange;
    @Autowired private AppProperties properties;
    @Autowired private Clock clock;

    @BeforeEach
    void emptyOutboxAndABoundQueue() {
        outbox.deleteAll();
        Queue queue = new Queue(QUEUE, false, false, false);
        admin.declareQueue(queue);
        admin.purgeQueue(QUEUE, false);
        admin.declareBinding(BindingBuilder.bind(queue).to(eventsExchange).with("parcel.created"));
    }

    @AfterEach
    void removeQueue() {
        admin.deleteQueue(QUEUE);
        outbox.deleteAll();
    }

    private OutboxEvent pendingEvent(UUID eventId) {
        return outbox.save(new OutboxEvent(UUID.randomUUID(), eventId, "parcel.created", "Parcel", "p-1",
                "{\"parcelId\":\"p-1\",\"trackingNo\":\"SD1\"}", Instant.now()));
    }

    @Test
    void confirmedEventIsMarkedPublishedAndArrivesAsPersistentJson() {
        UUID eventId = UUID.randomUUID();
        OutboxEvent pending = pendingEvent(eventId);

        relay.publishPendingEvents();

        OutboxEvent row = outbox.findById(pending.getId()).orElseThrow();
        assertThat(row.getPublishedAt()).isNotNull();
        assertThat(row.getAttempts()).isZero();
        assertThat(row.getLastError()).isNull();
        Message received = rabbit.receive(QUEUE, 5_000);
        assertThat(received).isNotNull();
        assertThat(new String(received.getBody(), StandardCharsets.UTF_8))
                .isEqualTo("{\"parcelId\":\"p-1\",\"trackingNo\":\"SD1\"}");
        assertThat(received.getMessageProperties().getContentType()).isEqualTo(MessageProperties.CONTENT_TYPE_JSON);
        assertThat(received.getMessageProperties().getReceivedDeliveryMode()).isEqualTo(MessageDeliveryMode.PERSISTENT);
        assertThat(received.getMessageProperties().getMessageId()).isEqualTo(eventId.toString());
        assertThat(received.getMessageProperties().getReceivedRoutingKey()).isEqualTo("parcel.created");
    }

    @Test
    void messageTheBrokerCannotTakeStaysInTheOutbox() {
        OutboxEvent pending = pendingEvent(UUID.randomUUID());
        AppProperties.Rabbit rabbitSettings = properties.rabbit();
        var toAMissingExchange = new AppProperties(properties.security(), properties.pricing(),
                new AppProperties.Rabbit("missing.exchange", rabbitSettings.deadLetterExchange(),
                        rabbitSettings.outboxPollIntervalMs(), rabbitSettings.confirmTimeoutMs()));

        new OutboxRelay(outbox, rabbit, toAMissingExchange, clock).publishPendingEvents();

        OutboxEvent row = outbox.findById(pending.getId()).orElseThrow();
        assertThat(row.getPublishedAt()).isNull();
        assertThat(row.getAttempts()).isEqualTo(1);
        assertThat(row.getLastError()).isNotBlank();
        assertThat(rabbit.receive(QUEUE, 500)).isNull();

        // and the next run with the right exchange sends it
        relay.publishPendingEvents();
        assertThat(outbox.findById(pending.getId()).orElseThrow().getPublishedAt()).isNotNull();
        assertThat(rabbit.receive(QUEUE, 5_000)).isNotNull();
    }
}
