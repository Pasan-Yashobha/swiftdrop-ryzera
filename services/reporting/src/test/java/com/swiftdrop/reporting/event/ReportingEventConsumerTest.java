package com.swiftdrop.reporting.event;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.swiftdrop.reporting.common.ParcelFactNotFoundException;
import com.swiftdrop.reporting.dto.EventEnvelope;
import com.swiftdrop.reporting.service.EventHandlerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.MDC;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * The listener container acknowledges a message when {@code onMessage} returns, retries it when it throws and
 * dead-letters it when it throws {@link AmqpRejectAndDontRequeueException} (see {@link PoisonMessageDlqTest} for the
 * container's retry rules).
 */
@ExtendWith(MockitoExtension.class)
class ReportingEventConsumerTest {

    @Mock
    private EventHandlerService eventHandlerService;

    private ObjectMapper objectMapper;
    private ReportingEventConsumer consumer;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        objectMapper.registerModule(new JavaTimeModule());
        consumer = new ReportingEventConsumer(objectMapper, eventHandlerService);
    }

    private Message createMessage(String json) {
        return new Message(json.getBytes(StandardCharsets.UTF_8), new MessageProperties());
    }

    @Test
    @DisplayName("Valid message: processed, and returns normally so the container acknowledges it")
    void testValidMessageProcessed() {
        UUID eventId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        String json = """
                {
                  "eventId": "%s",
                  "eventType": "parcel.created",
                  "occurredAt": "2026-11-05T09:00:00Z",
                  "correlationId": "test-corr",
                  "data": { "parcelId": "%s" }
                }
                """.formatted(eventId, parcelId);
        when(eventHandlerService.handle(any(EventEnvelope.class))).thenReturn(true);

        assertThatCode(() -> consumer.onMessage(createMessage(json))).doesNotThrowAnyException();

        ArgumentCaptor<EventEnvelope> handled = ArgumentCaptor.forClass(EventEnvelope.class);
        verify(eventHandlerService).handle(handled.capture());
        assertThat(handled.getValue().eventId()).isEqualTo(eventId);
        assertThat(handled.getValue().data()).containsEntry("parcelId", parcelId.toString());
    }

    @Test
    @DisplayName("Envelope that still uses the old payload field is processed too")
    void testLegacyPayloadFieldStillAccepted() {
        UUID parcelId = UUID.randomUUID();
        String json = """
                {
                  "eventId": "%s",
                  "eventType": "parcel.created",
                  "occurredAt": "2026-11-05T09:00:00Z",
                  "payload": { "parcelId": "%s" }
                }
                """.formatted(UUID.randomUUID(), parcelId);
        when(eventHandlerService.handle(any(EventEnvelope.class))).thenReturn(true);

        consumer.onMessage(createMessage(json));

        ArgumentCaptor<EventEnvelope> handled = ArgumentCaptor.forClass(EventEnvelope.class);
        verify(eventHandlerService).handle(handled.capture());
        assertThat(handled.getValue().data()).containsEntry("parcelId", parcelId.toString());
    }

    @Test
    @DisplayName("Corrupt JSON / Poison message: rejected without requeue (to DLQ)")
    void testCorruptJsonRejectedWithoutRequeue() {
        assertThatThrownBy(() -> consumer.onMessage(createMessage("{ invalid-json-not-parsable }")))
                .isInstanceOf(AmqpRejectAndDontRequeueException.class);

        verify(eventHandlerService, never()).handle(any());
    }

    @Test
    @DisplayName("Invalid envelope (missing eventId): rejected without requeue (to DLQ)")
    void testMissingEventIdRejectedWithoutRequeue() {
        String json = """
                {
                  "eventType": "parcel.created",
                  "occurredAt": "2026-11-05T09:00:00Z",
                  "data": {}
                }
                """;

        assertThatThrownBy(() -> consumer.onMessage(createMessage(json)))
                .isInstanceOf(AmqpRejectAndDontRequeueException.class);

        verify(eventHandlerService, never()).handle(any());
    }

    @Test
    @DisplayName("A failure of the handler is not swallowed, so the container can retry and finally dead-letter it")
    void testHandlerFailurePropagates() {
        UUID parcelId = UUID.randomUUID();
        String json = """
                {
                  "eventId": "%s",
                  "eventType": "parcel.status.delivered",
                  "occurredAt": "2026-11-05T09:00:00Z",
                  "correlationId": "corr-retry",
                  "data": { "parcelId": "%s" }
                }
                """.formatted(UUID.randomUUID(), parcelId);
        ParcelFactNotFoundException failure = new ParcelFactNotFoundException(parcelId);
        doThrow(failure).when(eventHandlerService).handle(any(EventEnvelope.class));

        assertThatThrownBy(() -> consumer.onMessage(createMessage(json))).isSameAs(failure);
    }

    @Test
    @DisplayName("The correlation id is in the MDC while the event is handled and removed afterwards")
    void testCorrelationIdIsScopedToTheHandling() {
        String json = """
                {
                  "eventId": "%s",
                  "eventType": "parcel.created",
                  "occurredAt": "2026-11-05T09:00:00Z",
                  "correlationId": "corr-123",
                  "data": { "parcelId": "%s" }
                }
                """.formatted(UUID.randomUUID(), UUID.randomUUID());
        String[] seen = new String[1];
        when(eventHandlerService.handle(any(EventEnvelope.class))).thenAnswer(invocation -> {
            seen[0] = MDC.get("correlationId");
            return true;
        });

        consumer.onMessage(createMessage(json));

        assertThat(seen[0]).isEqualTo("corr-123");
        assertThat(MDC.get("correlationId")).isNull();
    }
}
