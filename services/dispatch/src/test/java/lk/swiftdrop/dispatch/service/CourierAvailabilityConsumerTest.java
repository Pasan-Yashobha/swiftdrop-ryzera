package lk.swiftdrop.dispatch.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import lk.swiftdrop.dispatch.domain.CourierWorkload;
import lk.swiftdrop.dispatch.repository.CourierWorkloadRepository;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageProperties;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CourierAvailabilityConsumerTest {

    private CourierWorkloadRepository workloadRepository;
    private SseEmitterService sseEmitterService;
    private CourierAvailabilityConsumer consumer;

    private final UUID courierId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        workloadRepository = mock(CourierWorkloadRepository.class);
        sseEmitterService = mock(SseEmitterService.class);
        consumer = new CourierAvailabilityConsumer(workloadRepository, sseEmitterService, new ObjectMapper(),
                TestProperties.dispatchDefaults());
        when(workloadRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
    }

    private static Message message(String body) {
        return MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8))
                .setContentType(MessageProperties.CONTENT_TYPE_JSON).build();
    }

    private CourierWorkload savedWorkload() {
        ArgumentCaptor<CourierWorkload> captor = ArgumentCaptor.forClass(CourierWorkload.class);
        verify(workloadRepository).save(captor.capture());
        return captor.getValue();
    }

    @Test
    @DisplayName("The standard envelope {courierId, available, zoneId} updates the courier and keeps Dispatch's own load count")
    void updatesAvailabilityFromAnEnvelope() {
        UUID zoneId = UUID.randomUUID();
        CourierWorkload existing = new CourierWorkload(courierId, null, 2, 8, false, null);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(existing));

        consumer.handleCourierAvailabilityChanged(message("""
                {
                    "eventId": "7c1e9a52-0f4b-4a52-9d3e-2b8f0f1c6a11",
                    "eventType": "courier.availability.changed",
                    "version": 1,
                    "occurredAt": "2026-11-13T09:55:00Z",
                    "producer": "courier-service",
                    "correlationId": "abc",
                    "aggregateId": "%s",
                    "data": { "courierId": "%s", "available": true, "zoneId": "%s", "somethingNew": {"nested": 1} }
                }
                """.formatted(courierId, courierId, zoneId)));

        CourierWorkload saved = savedWorkload();
        assertThat(saved.isAvailable()).isTrue();
        assertThat(saved.getZoneId()).isEqualTo(zoneId);
        assertThat(saved.getActiveDeliveries()).isEqualTo(2);
        verify(sseEmitterService).broadcast(eq("workload.changed"), any());
    }

    @Test
    @DisplayName("A courier that goes offline stays registered with the load Dispatch counted")
    void goingOfflineKeepsTheLoad() {
        CourierWorkload existing = new CourierWorkload(courierId, null, 4, 8, true, null);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(existing));

        consumer.handleCourierAvailabilityChanged(message(
                "{\"data\":{\"courierId\":\"" + courierId + "\",\"available\":false}}"));

        CourierWorkload saved = savedWorkload();
        assertThat(saved.isAvailable()).isFalse();
        assertThat(saved.getActiveDeliveries()).isEqualTo(4);
        assertThat(saved.getZoneId()).isNull();
    }

    @Test
    @DisplayName("A courier Dispatch has not seen before is registered with the configured capacity")
    void registersAnUnknownCourier() {
        UUID zoneId = UUID.randomUUID();
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.empty());

        consumer.handleCourierAvailabilityChanged(message(
                "{\"courierId\":\"" + courierId + "\",\"available\":true,\"zoneId\":\"" + zoneId + "\"}"));

        CourierWorkload saved = savedWorkload();
        assertThat(saved.getCourierId()).isEqualTo(courierId);
        assertThat(saved.isAvailable()).isTrue();
        assertThat(saved.getZoneId()).isEqualTo(zoneId);
        assertThat(saved.getActiveDeliveries()).isZero();
        assertThat(saved.getMaxActive()).isEqualTo(8);
    }

    @Test
    @DisplayName("An event that reports activeDeliveries (older producers) sets the count")
    void reportedCountIsApplied() {
        CourierWorkload existing = new CourierWorkload(courierId, null, 2, 8, false, null);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(existing));

        consumer.handleCourierAvailabilityChanged(message("""
                { "eventType": "courier.availability.changed",
                  "data": { "courierId": "%s", "available": true, "activeDeliveries": 1 } }
                """.formatted(courierId)));

        CourierWorkload saved = savedWorkload();
        assertThat(saved.isAvailable()).isTrue();
        assertThat(saved.getActiveDeliveries()).isEqualTo(1);
    }

    @Test
    @DisplayName("Stale event older than lastAssignedAt never lowers the active deliveries count")
    void staleEventDoesNotLowerActiveDeliveries() {
        Instant assignmentTime = Instant.parse("2026-11-13T10:00:00Z");
        CourierWorkload existing = new CourierWorkload(courierId, null, 3, 8, true, assignmentTime);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(existing));

        // Event occurred before last assignment
        consumer.handleCourierAvailabilityChanged(message("""
                {
                    "eventType": "courier.availability.changed",
                    "occurredAt": "2026-11-13T09:55:00Z",
                    "data": {
                        "courierId": "%s",
                        "available": true,
                        "activeDeliveries": 1
                    }
                }
                """.formatted(courierId)));

        // Count remains 3 because event occurred before lastAssignedAt
        assertThat(savedWorkload().getActiveDeliveries()).isEqualTo(3);
    }

    @Test
    @DisplayName("An envelope that a producer serialised twice (a JSON string) is still understood")
    void acceptsADoubleEncodedEnvelope() throws Exception {
        CourierWorkload existing = new CourierWorkload(courierId, null, 0, 8, false, null);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(existing));
        String envelope = "{\"data\":{\"courierId\":\"" + courierId + "\",\"available\":true}}";

        consumer.handleCourierAvailabilityChanged(message(new ObjectMapper().writeValueAsString(envelope)));

        assertThat(savedWorkload().isAvailable()).isTrue();
    }

    @Test
    @DisplayName("Malformed messages are rejected (and dead-lettered), not swallowed")
    void malformedMessagesAreRejected() {
        String[] bad = {
                "not json at all",
                "[1,2,3]",
                "\"just a string\"",
                "",
                "{\"data\":{\"available\":true}}",
                "{\"data\":{\"courierId\":\"not-a-uuid\",\"available\":true}}",
                "{\"data\":{\"courierId\":\"" + courierId + "\"}}",
                "{\"data\":{\"courierId\":\"" + courierId + "\",\"available\":\"yes\"}}",
                "{\"data\":{\"courierId\":\"" + courierId + "\",\"available\":true,\"zoneId\":\"nope\"}}"
        };
        for (String body : bad) {
            assertThatThrownBy(() -> consumer.handleCourierAvailabilityChanged(message(body)))
                    .as(body)
                    .isInstanceOf(AmqpRejectAndDontRequeueException.class);
        }
        verify(workloadRepository, never()).save(any());
        verify(sseEmitterService, never()).broadcast(any(), any());
    }

    @Test
    @DisplayName("A failure while saving is thrown to the container (retry, then dead letter queue), never logged away")
    void persistenceFailuresPropagate() {
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.empty());
        when(workloadRepository.save(any())).thenThrow(new IllegalStateException("database is down"));

        assertThatThrownBy(() -> consumer.handleCourierAvailabilityChanged(message(
                "{\"courierId\":\"" + courierId + "\",\"available\":true}")))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("database is down");
    }
}
