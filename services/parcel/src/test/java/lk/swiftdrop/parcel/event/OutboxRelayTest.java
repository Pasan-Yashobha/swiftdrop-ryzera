package lk.swiftdrop.parcel.event;

import java.net.ConnectException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.parcel.config.AppProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.stubbing.Answer;
import org.springframework.amqp.AmqpConnectException;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.data.domain.PageRequest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OutboxRelayTest {

    private static final long CONFIRM_TIMEOUT_MS = 200;

    @Mock
    private OutboxRepository repository;

    @Mock
    private RabbitTemplate rabbitTemplate;

    private Clock clock;
    private AppProperties properties;
    private OutboxRelay relay;

    private static final Instant NOW = Instant.parse("2026-11-16T08:30:00Z");

    @BeforeEach
    void setUp() {
        clock = Clock.fixed(NOW, ZoneOffset.UTC);
        properties = propertiesFor("swiftdrop.events", "swiftdrop.dlx");
        relay = new OutboxRelay(repository, rabbitTemplate, properties, clock);
        // By default the broker confirms every message it is given.
        lenient().doAnswer(brokerAnswers(true, null))
                .when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));
    }

    private static AppProperties propertiesFor(String exchange, String deadLetterExchange) {
        return new AppProperties(
                new AppProperties.Security("test-token", "", "", ""),
                new AppProperties.Pricing("http://pricing:8080", 3000, 5000),
                new AppProperties.Rabbit(exchange, deadLetterExchange, 1000, CONFIRM_TIMEOUT_MS)
        );
    }

    /** The broker's answer to a publish: an ack or a nack, delivered through the message's correlation data. */
    private static Answer<Object> brokerAnswers(boolean ack, String reason) {
        return invocation -> {
            CorrelationData correlation = invocation.getArgument(3);
            correlation.getFuture().complete(new CorrelationData.Confirm(ack, reason));
            return null;
        };
    }

    private OutboxEvent createSampleEvent(String eventType, String payload) {
        UUID id = UUID.randomUUID();
        UUID eventId = UUID.randomUUID();
        return new OutboxEvent(id, eventId, eventType, "Parcel", "agg-123", payload, NOW.minusSeconds(60));
    }

    private void send(String exchange, String routingKey, ArgumentCaptor<Message> message,
            ArgumentCaptor<CorrelationData> correlation) {
        verify(rabbitTemplate).send(eq(exchange), eq(routingKey), message.capture(), correlation.capture());
    }

    @Test
    @DisplayName("When no events are pending, relay does not publish any messages or save records")
    void testPublishPendingEvents_noPendingEvents() {
        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(Collections.emptyList());

        relay.publishPendingEvents();

        verify(repository).findPendingEvents(PageRequest.of(0, 50));
        verify(rabbitTemplate, never()).send(any(), any(), any(Message.class), any(CorrelationData.class));
        verify(repository, never()).save(any());
    }

    @Test
    @DisplayName("Publishes pending batch to RabbitMQ with correct exchange, routing keys, and message properties")
    void testPublishPendingEvents_publishesBatchWithCorrectProperties() {
        OutboxEvent event1 = createSampleEvent("parcel.created", "{\"event\":\"created\"}");
        OutboxEvent event2 = createSampleEvent("parcel.status.delivered", "{\"event\":\"delivered\"}");

        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(List.of(event1, event2));

        relay.publishPendingEvents();

        // Verify AMQP publish for event 1
        ArgumentCaptor<Message> messageCaptor = ArgumentCaptor.forClass(Message.class);
        ArgumentCaptor<CorrelationData> correlationCaptor = ArgumentCaptor.forClass(CorrelationData.class);
        send("swiftdrop.events", "parcel.created", messageCaptor, correlationCaptor);
        Message msg1 = messageCaptor.getValue();
        assertThat(msg1.getMessageProperties().getContentType()).isEqualTo(MessageProperties.CONTENT_TYPE_JSON);
        assertThat(msg1.getMessageProperties().getDeliveryMode()).isEqualTo(MessageDeliveryMode.PERSISTENT);
        assertThat(msg1.getMessageProperties().getMessageId()).isEqualTo(event1.getEventId().toString());
        assertThat(new String(msg1.getBody())).isEqualTo(event1.getPayload());
        assertThat(correlationCaptor.getValue().getId()).isEqualTo(event1.getEventId().toString());

        // Verify AMQP publish for event 2
        send("swiftdrop.events", "parcel.status.delivered", messageCaptor, correlationCaptor);
        Message msg2 = messageCaptor.getValue();
        assertThat(msg2.getMessageProperties().getContentType()).isEqualTo(MessageProperties.CONTENT_TYPE_JSON);
        assertThat(msg2.getMessageProperties().getMessageId()).isEqualTo(event2.getEventId().toString());
        assertThat(new String(msg2.getBody())).isEqualTo(event2.getPayload());
        assertThat(correlationCaptor.getValue().getId()).isEqualTo(event2.getEventId().toString());

        // Verify published state updates
        assertThat(event1.getPublishedAt()).isEqualTo(NOW);
        assertThat(event1.getLastError()).isNull();
        assertThat(event1.getAttempts()).isZero();

        assertThat(event2.getPublishedAt()).isEqualTo(NOW);
        assertThat(event2.getLastError()).isNull();
        assertThat(event2.getAttempts()).isZero();

        verify(repository).save(event1);
        verify(repository).save(event2);
    }

    @Test
    @DisplayName("An event is marked as sent only after the broker's confirm has arrived")
    void testEventIsPublishedOnlyAfterTheConfirm() {
        OutboxEvent event = createSampleEvent("parcel.created", "{\"event\":\"confirm\"}");
        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(List.of(event));
        boolean[] publishedWhenSent = new boolean[1];
        lenient().doAnswer(invocation -> {
            publishedWhenSent[0] = event.getPublishedAt() != null;
            return brokerAnswers(true, null).answer(invocation);
        }).when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));

        relay.publishPendingEvents();

        assertThat(publishedWhenSent[0]).isFalse();
        assertThat(event.getPublishedAt()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("Without a publisher confirm the event stays pending, is counted as failed and the batch stops")
    void testNoConfirmKeepsEventPending() {
        OutboxEvent unconfirmed = createSampleEvent("parcel.created", "{\"event\":\"no-confirm\"}");
        OutboxEvent next = createSampleEvent("parcel.status.in_transit", "{\"event\":\"next\"}");
        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(List.of(unconfirmed, next));
        // The broker never answers: the correlation future is not completed.
        lenient().doNothing().when(rabbitTemplate)
                .send(eq("swiftdrop.events"), eq("parcel.created"), any(Message.class), any(CorrelationData.class));

        relay.publishPendingEvents();

        assertThat(unconfirmed.getPublishedAt()).isNull();
        assertThat(unconfirmed.getAttempts()).isEqualTo(1);
        assertThat(unconfirmed.getLastError()).contains("No publisher confirm within " + CONFIRM_TIMEOUT_MS + " ms");
        verify(repository).save(unconfirmed);
        verify(rabbitTemplate, never()).send(eq("swiftdrop.events"), eq("parcel.status.in_transit"),
                any(Message.class), any(CorrelationData.class));
        assertThat(next.getPublishedAt()).isNull();
        verify(repository, never()).save(next);
    }

    @Test
    @DisplayName("A nack from the broker keeps the event pending and records the reason")
    void testNackKeepsEventPending() {
        OutboxEvent event = createSampleEvent("parcel.created", "{\"event\":\"nack\"}");
        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(List.of(event));
        lenient().doAnswer(brokerAnswers(false, "queue limit reached"))
                .when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));

        relay.publishPendingEvents();

        assertThat(event.getPublishedAt()).isNull();
        assertThat(event.getAttempts()).isEqualTo(1);
        assertThat(event.getLastError()).isEqualTo("Broker rejected the message: queue limit reached");
        verify(repository).save(event);
    }

    @Test
    @DisplayName("A confirm future that fails keeps the event pending")
    void testFailedConfirmFutureKeepsEventPending() {
        OutboxEvent event = createSampleEvent("parcel.created", "{\"event\":\"future-failed\"}");
        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(List.of(event));
        lenient().doAnswer(invocation -> {
            CorrelationData correlation = invocation.getArgument(3);
            correlation.getFuture().completeExceptionally(new IllegalStateException("channel is gone"));
            return null;
        }).when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));

        relay.publishPendingEvents();

        assertThat(event.getPublishedAt()).isNull();
        assertThat(event.getAttempts()).isEqualTo(1);
        assertThat(event.getLastError()).startsWith("Publisher confirm failed").contains("channel is gone");
    }

    @Test
    @DisplayName("RabbitMQ publishing failure marks event failed, increments attempts, and halts batch to prevent poison pill loops")
    void testPublishPendingEvents_brokerFailureHaltsBatch() {
        OutboxEvent failingEvent = createSampleEvent("parcel.created", "{\"event\":\"fail\"}");
        OutboxEvent subsequentEvent = createSampleEvent("parcel.status.in_transit", "{\"event\":\"skipped\"}");

        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(List.of(failingEvent, subsequentEvent));
        doThrow(new AmqpConnectException(new ConnectException("RabbitMQ connection refused")))
                .when(rabbitTemplate)
                .send(eq("swiftdrop.events"), eq("parcel.created"), any(Message.class), any(CorrelationData.class));

        relay.publishPendingEvents();

        // Failing event assertions
        assertThat(failingEvent.getPublishedAt()).isNull();
        assertThat(failingEvent.getAttempts()).isEqualTo(1);
        assertThat(failingEvent.getLastError()).contains("RabbitMQ connection refused");
        verify(repository).save(failingEvent);

        // Subsequent event must NOT be published because batch stopped
        verify(rabbitTemplate, never()).send(eq("swiftdrop.events"), eq("parcel.status.in_transit"),
                any(Message.class), any(CorrelationData.class));
        assertThat(subsequentEvent.getPublishedAt()).isNull();
        assertThat(subsequentEvent.getAttempts()).isZero();
        verify(repository, never()).save(subsequentEvent);
    }

    @Test
    @DisplayName("Broker failure error message longer than 500 characters is safely truncated")
    void testPublishPendingEvents_truncatesLongBrokerErrorMessage() {
        OutboxEvent event = createSampleEvent("parcel.created", "{\"event\":\"long_error\"}");
        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(List.of(event));

        String hugeErrorMessage = "Error: " + "X".repeat(600);
        doThrow(new AmqpException(hugeErrorMessage))
                .when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));

        relay.publishPendingEvents();

        assertThat(event.getLastError()).hasSize(500);
        assertThat(event.getLastError()).startsWith("Error: XXX");
        assertThat(event.getAttempts()).isEqualTo(1);
        verify(repository).save(event);
    }

    @Test
    @DisplayName("Uses custom exchange defined in AppProperties")
    void testPublishPendingEvents_usesCustomExchange() {
        OutboxRelay customRelay = new OutboxRelay(repository, rabbitTemplate,
                propertiesFor("custom.events.exchange", "custom.dlx"), clock);

        OutboxEvent event = createSampleEvent("parcel.created", "{\"event\":\"custom\"}");
        when(repository.findPendingEvents(PageRequest.of(0, 50))).thenReturn(List.of(event));

        customRelay.publishPendingEvents();

        verify(rabbitTemplate).send(eq("custom.events.exchange"), eq("parcel.created"), any(Message.class),
                any(CorrelationData.class));
        assertThat(event.getPublishedAt()).isEqualTo(NOW);
    }
}
