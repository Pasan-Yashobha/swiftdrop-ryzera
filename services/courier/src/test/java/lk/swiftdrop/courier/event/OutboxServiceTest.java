package lk.swiftdrop.courier.event;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.domain.OutboxEvent;
import lk.swiftdrop.courier.domain.VehicleType;
import lk.swiftdrop.courier.repository.OutboxEventRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.slf4j.MDC;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/** H-07: the event Courier owes Dispatch, in the standard envelope of docs/events/envelope.schema.json. */
class OutboxServiceTest {

    private final Instant now = Instant.parse("2026-11-18T05:30:00.123456Z");
    private final OutboxEventRepository repository = mock(OutboxEventRepository.class);
    private final ObjectMapper mapper = new ObjectMapper();
    private final OutboxService outbox = new OutboxService(repository, mapper, Clock.fixed(now, ZoneOffset.UTC));

    private final UUID courierId = UUID.fromString("c0000001-0000-0000-0000-000000000001");
    private final UUID zoneId = UUID.fromString("00000000-0000-0000-0000-0000000000a1");

    @AfterEach
    void clearMdc() {
        MDC.clear();
    }

    private OutboxEvent saved() {
        ArgumentCaptor<OutboxEvent> captor = ArgumentCaptor.forClass(OutboxEvent.class);
        verify(repository).save(captor.capture());
        return captor.getValue();
    }

    @Test
    void availabilityChangedIsAStandardEnvelopeWithCourierIdAvailableAndZone() throws Exception {
        MDC.put("correlationId", "corr-7");
        CourierProfile profile = new CourierProfile(courierId, "Saman", null, VehicleType.BIKE, null, false, 0, 8,
                zoneId, now);

        outbox.availabilityChanged(profile);

        OutboxEvent event = saved();
        assertThat(event.getEventType()).isEqualTo("courier.availability.changed");
        assertThat(event.getAggregateId()).isEqualTo(courierId.toString());
        assertThat(event.getCreatedAt()).isEqualTo(now);
        assertThat(event.getSentAt()).isNull();

        JsonNode json = mapper.readTree(event.getPayload());
        assertThat(json.fieldNames()).toIterable().containsExactlyInAnyOrder("eventId", "eventType", "version",
                "occurredAt", "producer", "correlationId", "aggregateId", "data");
        assertThat(UUID.fromString(json.get("eventId").asText())).hasToString(event.getEventId());
        assertThat(json.get("eventType").asText()).isEqualTo("courier.availability.changed");
        assertThat(json.get("version").asInt()).isEqualTo(1);
        assertThat(Instant.parse(json.get("occurredAt").asText())).isEqualTo(now);
        assertThat(json.get("producer").asText()).isEqualTo("courier-service");
        assertThat(json.get("correlationId").asText()).isEqualTo("corr-7");
        assertThat(json.get("aggregateId").asText()).isEqualTo(courierId.toString());
        assertThat(json.get("data").isObject()).isTrue();
        assertThat(json.get("data").fieldNames()).toIterable().containsExactly("courierId", "available", "zoneId");
        assertThat(json.at("/data/courierId").asText()).isEqualTo(courierId.toString());
        assertThat(json.at("/data/available").isBoolean()).isTrue();
        assertThat(json.at("/data/available").asBoolean()).isFalse();
        assertThat(json.at("/data/zoneId").asText()).isEqualTo(zoneId.toString());
    }

    @Test
    void theZoneIsLeftOutWhenTheCourierHasNone() throws Exception {
        CourierProfile profile = CourierProfile.createNew(courierId, "Saman", null, null, null, 8, null, now);

        outbox.availabilityChanged(profile);

        JsonNode json = mapper.readTree(saved().getPayload());
        assertThat(json.at("/data/available").asBoolean()).isTrue();
        assertThat(json.get("data").has("zoneId")).isFalse();
        assertThat(json.get("correlationId").asText()).isNotBlank();
    }

    @Test
    void everyEventGetsItsOwnIds() {
        outbox.record("courier.test.happened", "agg-1", Map.of("a", 1));
        outbox.record("courier.test.happened", "agg-1", Map.of("a", 1));

        ArgumentCaptor<OutboxEvent> captor = ArgumentCaptor.forClass(OutboxEvent.class);
        verify(repository, org.mockito.Mockito.times(2)).save(captor.capture());
        assertThat(captor.getAllValues().get(0).getEventId()).isNotEqualTo(captor.getAllValues().get(1).getEventId());
        assertThat(captor.getAllValues().get(0).getId()).isNotEqualTo(captor.getAllValues().get(1).getId());
    }
}
