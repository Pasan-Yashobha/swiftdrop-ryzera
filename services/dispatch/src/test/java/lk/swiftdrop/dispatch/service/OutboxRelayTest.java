package lk.swiftdrop.dispatch.service;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.dispatch.config.RabbitConfig;
import lk.swiftdrop.dispatch.domain.OutboxEvent;
import lk.swiftdrop.dispatch.repository.OutboxEventRepository;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.stubbing.Stubber;
import org.springframework.amqp.AmqpConnectException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class OutboxRelayTest {

    private static final String ENVELOPE = "{\"eventType\":\"parcel.assigned\",\"data\":{\"parcelId\":\"p1\"}}";

    private OutboxEventRepository outboxRepository;
    private RabbitTemplate rabbitTemplate;
    private OutboxRelay outboxRelay;

    @BeforeEach
    void setUp() {
        outboxRepository = mock(OutboxEventRepository.class);
        rabbitTemplate = mock(RabbitTemplate.class);
        outboxRelay = new OutboxRelay(outboxRepository, rabbitTemplate, TestProperties.withConfirmTimeout(100));
    }

    private static OutboxEvent event(String type) {
        return new OutboxEvent(UUID.randomUUID(), type, UUID.randomUUID(), ENVELOPE, Instant.now());
    }

    /** The broker answers the publish with this confirm; null means that it never answers. */
    private Stubber brokerConfirms(Boolean ack) {
        return doAnswer(invocation -> {
            if (ack != null) {
                CorrelationData correlation = invocation.getArgument(3);
                correlation.getFuture().complete(new CorrelationData.Confirm(ack, ack ? null : "no queue"));
            }
            return null;
        });
    }

    @Test
    @DisplayName("Publishes the stored envelope as the raw JSON body (not a quoted string) and marks it sent after the confirm")
    void publishesTheRawEnvelope() {
        OutboxEvent event = event("parcel.assigned");
        when(outboxRepository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(event));
        brokerConfirms(true).when(rabbitTemplate).send(eq(RabbitConfig.TOPIC_EXCHANGE), eq("parcel.assigned"),
                any(Message.class), any(CorrelationData.class));

        outboxRelay.publishPendingEvents();

        ArgumentCaptor<Message> message = ArgumentCaptor.forClass(Message.class);
        verify(rabbitTemplate).send(eq(RabbitConfig.TOPIC_EXCHANGE), eq("parcel.assigned"), message.capture(),
                any(CorrelationData.class));
        assertThat(new String(message.getValue().getBody(), StandardCharsets.UTF_8)).isEqualTo(ENVELOPE);
        MessageProperties properties = message.getValue().getMessageProperties();
        assertThat(properties.getContentType()).isEqualTo(MessageProperties.CONTENT_TYPE_JSON);
        assertThat(properties.getDeliveryMode()).isEqualTo(MessageDeliveryMode.PERSISTENT);
        assertThat(properties.getMessageId()).isEqualTo(event.getId().toString());

        ArgumentCaptor<OutboxEvent> saved = ArgumentCaptor.forClass(OutboxEvent.class);
        verify(outboxRepository).save(saved.capture());
        assertThat(saved.getValue().getSentAt()).isNotNull();
    }

    @Test
    @DisplayName("An event is not marked sent when the broker rejects it, and the batch stops")
    void brokerNackKeepsTheEventPending() {
        OutboxEvent first = event("parcel.assigned");
        OutboxEvent second = event("parcel.reassigned");
        when(outboxRepository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first, second));
        brokerConfirms(false).when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));

        outboxRelay.publishPendingEvents();

        assertThat(first.getSentAt()).isNull();
        assertThat(second.getSentAt()).isNull();
        verify(outboxRepository, never()).save(any());
        verify(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));
    }

    @Test
    @DisplayName("An event is not marked sent when the broker never confirms it")
    void missingConfirmKeepsTheEventPending() {
        OutboxEvent event = event("parcel.assigned");
        when(outboxRepository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(event));
        brokerConfirms(null).when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));

        outboxRelay.publishPendingEvents();

        assertThat(event.getSentAt()).isNull();
        verify(outboxRepository, never()).save(any());
    }

    @Test
    @DisplayName("Events confirmed before a failure stay sent; the failed one and the rest are retried in the next cycle")
    void failureMidBatchKeepsTheEarlierEvents() {
        OutboxEvent first = event("parcel.assigned");
        OutboxEvent second = event("parcel.reassigned");
        OutboxEvent third = event("parcel.assigned");
        when(outboxRepository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first, second, third));
        brokerConfirms(true).when(rabbitTemplate).send(eq(RabbitConfig.TOPIC_EXCHANGE), eq("parcel.assigned"),
                any(Message.class), any(CorrelationData.class));
        doThrow(new AmqpConnectException(new java.net.ConnectException("broker is down")))
                .when(rabbitTemplate).send(eq(RabbitConfig.TOPIC_EXCHANGE), eq("parcel.reassigned"),
                        any(Message.class), any(CorrelationData.class));

        outboxRelay.publishPendingEvents();

        assertThat(first.getSentAt()).isNotNull();
        assertThat(second.getSentAt()).isNull();
        assertThat(third.getSentAt()).isNull();
        verify(outboxRepository).save(first);
        verify(outboxRepository, never()).save(second);
        verify(outboxRepository, never()).save(third);
    }

    @Test
    @DisplayName("Nothing is published when there are no pending events")
    void nothingPending() {
        when(outboxRepository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of());

        outboxRelay.publishPendingEvents();

        verifyNoInteractions(rabbitTemplate);
    }

    @Test
    @DisplayName("An interrupted relay keeps the event pending and restores the interrupt flag")
    void interruptKeepsTheEventPending() {
        OutboxEvent event = event("parcel.assigned");
        when(outboxRepository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(event));
        brokerConfirms(null).when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));

        Thread.currentThread().interrupt();
        try {
            outboxRelay.publishPendingEvents();
            assertThat(Thread.currentThread().isInterrupted()).isTrue();
        } finally {
            Thread.interrupted(); // clear the flag for the other tests
        }

        assertThat(event.getSentAt()).isNull();
        verify(outboxRepository, never()).save(any());
    }
}
