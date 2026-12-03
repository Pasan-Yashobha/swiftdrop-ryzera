package lk.swiftdrop.dispatch.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import lk.swiftdrop.dispatch.domain.AssignmentStatus;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageProperties;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

class ParcelStatusConsumerTest {

    private AssignmentService assignmentService;
    private ParcelStatusConsumer consumer;

    private final UUID parcelId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        assignmentService = mock(AssignmentService.class);
        consumer = new ParcelStatusConsumer(assignmentService, new ObjectMapper());
    }

    private static Message message(String body) {
        return MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8))
                .setContentType(MessageProperties.CONTENT_TYPE_JSON).build();
    }

    private String envelope(String eventType) {
        return """
                {
                    "eventId": "7c1e9a52-0f4b-4a52-9d3e-2b8f0f1c6a11",
                    "eventType": "%s",
                    "version": 1,
                    "occurredAt": "2026-11-01T08:30:12Z",
                    "producer": "parcel-service",
                    "correlationId": "b41d0c2e",
                    "aggregateId": "%s",
                    "data": { "parcelId": "%s", "trackingNo": "SD24000123", "courierId": "%s", "customerId": "USR-2201",
                              "deliveredAt": "2026-11-01T08:30:12Z", "pricing": { "totalAmount": 450.00 } }
                }
                """.formatted(eventType, parcelId, parcelId, UUID.randomUUID());
    }

    @ParameterizedTest(name = "{0} closes the assignment as {1}")
    @CsvSource({
            "parcel.status.delivered, COMPLETED, Parcel delivered",
            "parcel.status.returned, COMPLETED, Parcel returned",
            "parcel.status.failed, COMPLETED, Delivery failed",
            "parcel.status.rescheduled, CANCELLED, Parcel rescheduled",
            "parcel.cancelled, CANCELLED, Parcel cancelled"
    })
    @DisplayName("Events that take a parcel out of the courier's hands close the active assignment")
    void closesTheAssignment(String eventType, AssignmentStatus status, String reason) {
        consumer.handleParcelEvent(message(envelope(eventType)));

        verify(assignmentService).closeActiveAssignment(parcelId, status, reason);
    }

    @ParameterizedTest
    @ValueSource(strings = {"parcel.created", "parcel.assigned", "parcel.reassigned", "parcel.status.picked_up",
            "parcel.status.in_transit", "parcel.status.out_for_delivery", "courier.availability.changed"})
    @DisplayName("Other events are ignored")
    void ignoresOtherEvents(String eventType) {
        consumer.handleParcelEvent(message(envelope(eventType)));

        verifyNoInteractions(assignmentService);
    }

    @Test
    @DisplayName("The aggregateId identifies the parcel when data has no parcelId")
    void fallsBackToTheAggregateId() {
        consumer.handleParcelEvent(message("{\"eventType\":\"parcel.status.delivered\",\"aggregateId\":\"" + parcelId
                + "\",\"data\":{\"trackingNo\":\"SD1\"}}"));

        verify(assignmentService).closeActiveAssignment(parcelId, AssignmentStatus.COMPLETED, "Parcel delivered");
    }

    @Test
    @DisplayName("The routing key is the event type when the body does not say")
    void fallsBackToTheRoutingKey() {
        Message message = MessageBuilder.withBody(("{\"data\":{\"parcelId\":\"" + parcelId + "\"}}").getBytes(StandardCharsets.UTF_8))
                .setContentType(MessageProperties.CONTENT_TYPE_JSON)
                .setReceivedRoutingKey("parcel.cancelled")
                .build();

        consumer.handleParcelEvent(message);

        verify(assignmentService).closeActiveAssignment(parcelId, AssignmentStatus.CANCELLED, "Parcel cancelled");
    }

    @Test
    @DisplayName("A message without any event type is ignored")
    void ignoresMessagesWithoutAType() {
        consumer.handleParcelEvent(message("{\"data\":{\"parcelId\":\"" + parcelId + "\"}}"));

        verifyNoInteractions(assignmentService);
    }

    @Test
    @DisplayName("Malformed messages are rejected (and dead-lettered), not swallowed")
    void malformedMessagesAreRejected() {
        String[] bad = {
                "not json",
                "[]",
                "{\"eventType\":\"parcel.status.delivered\",\"data\":{}}",
                "{\"eventType\":\"parcel.status.delivered\",\"data\":{\"parcelId\":\"PCL-000123\"}}"
        };
        for (String body : bad) {
            assertThatThrownBy(() -> consumer.handleParcelEvent(message(body)))
                    .as(body)
                    .isInstanceOf(AmqpRejectAndDontRequeueException.class);
        }
        verify(assignmentService, never()).closeActiveAssignment(any(), any(), any());
    }

    @Test
    @DisplayName("A failure while closing the assignment is thrown to the container (retry, then dead letter queue)")
    void failuresPropagate() {
        doThrow(new IllegalStateException("database is down"))
                .when(assignmentService).closeActiveAssignment(any(), any(), any());

        assertThatThrownBy(() -> consumer.handleParcelEvent(message(envelope("parcel.status.delivered"))))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("database is down");
    }
}
