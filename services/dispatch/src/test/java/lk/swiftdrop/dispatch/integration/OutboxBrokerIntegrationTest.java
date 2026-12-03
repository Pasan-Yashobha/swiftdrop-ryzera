package lk.swiftdrop.dispatch.integration;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.ServerSocket;
import java.util.UUID;
import lk.swiftdrop.dispatch.config.RabbitConfig;
import lk.swiftdrop.dispatch.domain.OutboxEvent;
import lk.swiftdrop.dispatch.service.OutboxRelay;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.amqp.rabbit.connection.CachingConnectionFactory;
import org.springframework.amqp.rabbit.connection.CachingConnectionFactory.ConfirmType;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;

import static org.assertj.core.api.Assertions.assertThat;

/** H-05 and M-14: what the outbox relay really puts on the broker, and when it considers an event sent. */
class OutboxBrokerIntegrationTest extends AbstractDispatchIntegrationTest {

    private static final String TEST_QUEUE = "it.dispatch.outbox.q";

    private final UUID parcelId = UUID.randomUUID();
    private final UUID courierA = UUID.randomUUID();
    private final UUID courierB = UUID.randomUUID();

    @Autowired
    private OutboxRelay outboxRelay;

    @BeforeEach
    void bindATestQueue() {
        Queue queue = new Queue(TEST_QUEUE, false, false, false);
        rabbitAdmin.declareQueue(queue);
        rabbitAdmin.declareBinding(BindingBuilder.bind(queue)
                .to(new TopicExchange(RabbitConfig.TOPIC_EXCHANGE, true, false)).with("parcel.*"));
        rabbitAdmin.purgeQueue(TEST_QUEUE, false);
    }

    @AfterEach
    void dropTheTestQueue() {
        rabbitAdmin.deleteQueue(TEST_QUEUE);
    }

    @Test
    @DisplayName("The broker receives the envelope as a JSON object, not as a quoted JSON string")
    void relayPublishesAJsonObject() throws Exception {
        courier(courierA, 0);
        assignmentService.assignManual(parcelId, courierA, DISPATCHER);

        outboxRelay.publishPendingEvents();

        Message message = rabbitTemplate.receive(TEST_QUEUE, 5000);
        assertThat(message).as("message on the broker").isNotNull();
        String body = readBody(message);
        assertThat(body).startsWith("{").endsWith("}");
        JsonNode envelope = objectMapper.readTree(body);
        assertThat(envelope.isObject()).isTrue();
        assertThat(envelope.isTextual()).isFalse();
        assertThat(envelope.get("eventType").asText()).isEqualTo("parcel.assigned");
        assertThat(envelope.get("version").asInt()).isEqualTo(1);
        assertThat(envelope.get("producer").asText()).isEqualTo("dispatch-service");
        assertThat(envelope.get("aggregateId").asText()).isEqualTo(parcelId.toString());
        JsonNode data = envelope.get("data");
        assertThat(data.isObject()).isTrue();
        assertThat(data.get("parcelId").asText()).isEqualTo(parcelId.toString());
        assertThat(data.get("courierId").asText()).isEqualTo(courierA.toString());
        assertThat(data.get("strategy").asText()).isEqualTo("MANUAL");
        assertThat(data.get("assignedBy").asText()).isEqualTo(DISPATCHER.toString());

        MessageProperties properties = message.getMessageProperties();
        assertThat(properties.getContentType()).isEqualTo(MessageProperties.CONTENT_TYPE_JSON);
        assertThat(properties.getReceivedDeliveryMode()).isEqualTo(MessageDeliveryMode.PERSISTENT);
        assertThat(properties.getMessageId()).isEqualTo(envelope.get("eventId").asText());
        assertThat(properties.getReceivedRoutingKey()).isEqualTo("parcel.assigned");

        // Marked as sent only after the broker's publisher confirm came back
        assertThat(outboxRepository.findAll()).singleElement()
                .satisfies(event -> assertThat(event.getSentAt()).isNotNull());
    }

    @Test
    @DisplayName("parcel.reassigned is a JSON object with the ids the consumers read")
    void reassignedEventIsAJsonObject() throws Exception {
        courier(courierA, 0);
        courier(courierB, 0);
        assignmentService.assignManual(parcelId, courierA, DISPATCHER);
        assignmentService.reassign(parcelId, courierB, "Courier vehicle breakdown", DISPATCHER);

        outboxRelay.publishPendingEvents();

        Message first = rabbitTemplate.receive(TEST_QUEUE, 5000);
        Message second = rabbitTemplate.receive(TEST_QUEUE, 5000);
        assertThat(first).isNotNull();
        assertThat(second).isNotNull();
        JsonNode firstEnvelope = objectMapper.readTree(readBody(first));
        JsonNode secondEnvelope = objectMapper.readTree(readBody(second));
        assertThat(firstEnvelope.isObject()).isTrue();
        assertThat(secondEnvelope.isObject()).isTrue();
        assertThat(java.util.List.of(firstEnvelope.get("eventType").asText(), secondEnvelope.get("eventType").asText()))
                .containsExactlyInAnyOrder("parcel.assigned", "parcel.reassigned");
        JsonNode reassigned = firstEnvelope.get("eventType").asText().equals("parcel.reassigned") ? firstEnvelope : secondEnvelope;
        JsonNode data = reassigned.get("data");
        assertThat(data.get("courierId").asText()).isEqualTo(courierB.toString());
        assertThat(data.get("newCourierId").asText()).isEqualTo(courierB.toString());
        assertThat(data.get("oldCourierId").asText()).isEqualTo(courierA.toString());
        assertThat(data.get("previousCourierId").asText()).isEqualTo(courierA.toString());
        assertThat(data.get("reason").asText()).isEqualTo("Courier vehicle breakdown");
        assertThat(data.get("reassignedBy").asText()).isEqualTo(DISPATCHER.toString());
        assertThat(outboxRepository.findAll()).extracting(OutboxEvent::getSentAt).doesNotContainNull();
    }

    @Test
    @DisplayName("An event the broker cannot take stays pending for the next cycle")
    void eventsStayPendingWhenTheBrokerCannotBeReached() throws Exception {
        courier(courierA, 0);
        assignmentService.assignManual(parcelId, courierA, DISPATCHER);

        int closedPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            closedPort = socket.getLocalPort();
        }
        CachingConnectionFactory offline = new CachingConnectionFactory("127.0.0.1", closedPort);
        offline.setPublisherConfirmType(ConfirmType.CORRELATED);
        offline.setConnectionTimeout(500);
        OutboxRelay offlineRelay = new OutboxRelay(outboxRepository, new RabbitTemplate(offline),
                TestProperties.withConfirmTimeout(500));

        offlineRelay.publishPendingEvents();

        assertThat(outboxRepository.findAll()).singleElement()
                .satisfies(event -> assertThat(event.getSentAt()).isNull());
        assertThat(rabbitTemplate.receive(TEST_QUEUE, 200)).isNull();

        // the real relay then delivers it
        outboxRelay.publishPendingEvents();
        assertThat(rabbitTemplate.receive(TEST_QUEUE, 5000)).isNotNull();
        offline.destroy();
    }
}
