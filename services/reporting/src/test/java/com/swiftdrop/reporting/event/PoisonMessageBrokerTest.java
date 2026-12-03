package com.swiftdrop.reporting.event;

import com.swiftdrop.reporting.dto.EventEnvelope;
import com.swiftdrop.reporting.repository.ParcelFactRepository;
import com.swiftdrop.reporting.service.EventHandlerService;
import com.swiftdrop.reporting.testsupport.AbstractIntegrationTest;
import com.swiftdrop.reporting.testsupport.ParcelEnvelopes;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.containers.RabbitMQContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

/**
 * H-10 against a real broker: with the listener running, a message that can never be processed ends up in
 * reporting.dlq after the configured number of attempts and does not keep reporting.q from delivering the messages
 * behind it (the tests run with 3 attempts and 20 ms back-off, see application-test.yml).
 */
@Testcontainers
@TestPropertySource(properties = "spring.rabbitmq.listener.simple.auto-startup=true")
class PoisonMessageBrokerTest extends AbstractIntegrationTest {

    private static final String EXCHANGE = "swiftdrop.events";
    private static final String QUEUE = "reporting.q";
    private static final String DLQ = "reporting.dlq";
    private static final UUID MERCHANT = UUID.fromString("9a1e6d3c-52a4-4c3b-8d0e-7b2f4a6c1d55");

    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");

    @Container
    @ServiceConnection
    static RabbitMQContainer rabbit = new RabbitMQContainer(DockerImageName.parse("rabbitmq:3.13-management-alpine"));

    @Autowired
    private RabbitTemplate rabbitTemplate;
    @Autowired
    private AmqpAdmin amqpAdmin;
    @Autowired
    private ParcelFactRepository parcelFacts;
    @SpyBean
    private EventHandlerService eventHandlerService;

    @BeforeEach
    void emptyQueues() {
        amqpAdmin.purgeQueue(DLQ);
        amqpAdmin.purgeQueue(QUEUE);
    }

    private void publish(String routingKey, String json) {
        MessageProperties properties = new MessageProperties();
        properties.setContentType(MessageProperties.CONTENT_TYPE_JSON);
        rabbitTemplate.send(EXCHANGE, routingKey, new Message(json.getBytes(StandardCharsets.UTF_8), properties));
    }

    private List<Message> awaitDeadLetters(int expected) {
        List<Message> received = new ArrayList<>();
        await().atMost(Duration.ofSeconds(20)).until(() -> {
            Message message = rabbitTemplate.receive(DLQ);
            if (message != null) {
                received.add(message);
            }
            return received.size() >= expected;
        });
        return received;
    }

    @Test
    @DisplayName("poison messages are dead-lettered after the retries, and a valid message behind them is still processed")
    void poisonMessagesGoToTheDlqAndTheQueueKeepsWorking() {
        UUID orphanParcel = UUID.randomUUID();
        UUID orphanEvent = UUID.randomUUID();
        UUID goodParcel = UUID.randomUUID();

        // 1. not JSON at all: rejected at once
        publish("parcel.created", "{ this is not json");
        // 2. a status event whose parcel.created never arrived: tried 3 times, then rejected
        publish("parcel.status.delivered", """
                {"eventId":"%s","eventType":"parcel.status.delivered","version":1,"occurredAt":"2026-11-05T09:40:00Z",
                 "producer":"parcel-service","correlationId":"corr-orphan","aggregateId":"%s",
                 "data":{"parcelId":"%s","toStatus":"DELIVERED"}}""".formatted(orphanEvent, orphanParcel, orphanParcel));
        // 3. an event whose parcel id is not a UUID: can never succeed, rejected without retries
        publish("parcel.created", """
                {"eventId":"%s","eventType":"parcel.created","version":1,"occurredAt":"2026-11-05T09:40:00Z",
                 "producer":"parcel-service","correlationId":"corr-bad-id","aggregateId":"PCL-000123",
                 "data":{"parcelId":"PCL-000123","trackingNo":"SD260001ABC"}}""".formatted(UUID.randomUUID()));
        // 4. a good one, behind all of them
        publish("parcel.created", ParcelEnvelopes.created("2026-11-05T08:00:00Z", goodParcel, "SD260004GOO", MERCHANT));

        List<Message> deadLetters = awaitDeadLetters(3);
        await().atMost(Duration.ofSeconds(20)).untilAsserted(() ->
                assertThat(parcelFacts.findById(goodParcel)).isPresent());

        assertThat(deadLetters).hasSize(3).allSatisfy(message -> {
            // dead-lettered by the broker because the consumer rejected it without requeue
            assertThat(message.getMessageProperties().getHeaders()).containsKey("x-death");
            assertThat(message.getMessageProperties().getReceivedRoutingKey()).isEqualTo(DLQ);
        });
        assertThat(deadLetters).extracting(m -> new String(m.getBody(), StandardCharsets.UTF_8))
                .anySatisfy(body -> assertThat(body).contains("this is not json"))
                .anySatisfy(body -> assertThat(body).contains(orphanEvent.toString()))
                .anySatisfy(body -> assertThat(body).contains("PCL-000123"));

        // the orphan was attempted exactly 3 times (max-attempts), the unusable parcel id once
        verify(eventHandlerService, times(3)).handle(argThat((EventEnvelope e) -> e != null
                && orphanEvent.equals(e.eventId())));

        // nothing is left on the work queue and the consumer is still attached
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> {
            Properties info = amqpAdmin.getQueueProperties(QUEUE);
            assertThat(info).isNotNull();
            assertThat(info.get("QUEUE_MESSAGE_COUNT")).isEqualTo(0);
            assertThat((Integer) info.get("QUEUE_CONSUMER_COUNT")).isGreaterThanOrEqualTo(1);
        });
    }
}
