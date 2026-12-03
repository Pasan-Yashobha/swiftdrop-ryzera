package com.swiftdrop.reporting.dto;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * C-02: Reporting must read the event body from {@code data}, the field of docs/events/envelope.schema.json that
 * every producer writes. The samples below are envelopes exactly as the producers send them (field order, names and
 * value types of Parcel's {@code OutboxService}/{@code ParcelService} and Dispatch's outbox), not as Reporting
 * would like them to look.
 */
class EventEnvelopeContractTest {

    /** A plain mapper on purpose: reading the contract must not depend on how Spring Boot configures Jackson. */
    private final ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());

    private static final String PARCEL_ID = "3fa85f64-5717-4562-b3fc-2c963f66afa6";
    private static final String MERCHANT_ID = "9a1e6d3c-52a4-4c3b-8d0e-7b2f4a6c1d55";
    private static final String COURIER_ID = "c0000001-0000-0000-0000-000000000001";

    /**
     * parcel.created of a merchant booking, as Parcel's parcelCreatedData builds it: ids, tracking number, the route
     * details Tracking shows, the zone ids of the route and the fee Reporting counts.
     */
    static final String PARCEL_CREATED = """
            {"eventId":"0b9c1f0e-4a39-4c6e-9d63-2f8b6f0f7a11","eventType":"parcel.created","version":1,
             "occurredAt":"2026-11-05T08:00:00.123456Z","producer":"parcel-service",
             "correlationId":"b41d0c2e-6a7f-4c55-9f0e-1c2d3e4f5a6b","aggregateId":"%s",
             "data":{"parcelId":"%s","trackingNo":"SD260001ABC","merchantId":"%s","pickupCity":"Colombo",
                     "dropoffCity":"Kandy","size":"SMALL","weightKg":1.50,"serviceType":"STANDARD",
                     "pickupZoneId":"22222222-2222-2222-2222-222222222221",
                     "dropoffZoneId":"22222222-2222-2222-2222-222222222222","fee":"450.00","currency":"LKR"}}
            """.formatted(PARCEL_ID, PARCEL_ID, MERCHANT_ID);

    /** parcel.status.delivered with the nested pricing block and currency that Parcel adds for DELIVERED. */
    static final String PARCEL_DELIVERED = """
            {"eventId":"5d1c2a7e-8f3b-4e0a-b6d4-1a9c3e5f7b22","eventType":"parcel.status.delivered","version":1,
             "occurredAt":"2026-11-05T09:40:00.654321Z","producer":"parcel-service",
             "correlationId":"b41d0c2e-6a7f-4c55-9f0e-1c2d3e4f5a6b","aggregateId":"%s",
             "data":{"parcelId":"%s","trackingNo":"SD260001ABC","fromStatus":"OUT_FOR_DELIVERY","toStatus":"DELIVERED",
                     "courierId":"%s","customerId":"7e2f9a10-3c5d-4b8a-9e61-0d4f2a8c6b33","merchantId":"%s",
                     "deliveredAt":"2026-11-05T09:40:00.654321Z",
                     "pricing":{"baseAmount":350.00,"weightAmount":50.00,"sizeAmount":0,"expressAmount":0,
                                "discountAmount":0,"totalAmount":400.00},"currency":"LKR"}}
            """.formatted(PARCEL_ID, PARCEL_ID, COURIER_ID, MERCHANT_ID);

    /** parcel.cancelled of a customer parcel (no merchant), with the reason Parcel passes on. */
    static final String PARCEL_CANCELLED = """
            {"eventId":"a3f0e1d2-9b4c-4a67-8c15-6e2d7f0b9a44","eventType":"parcel.cancelled","version":1,
             "occurredAt":"2026-11-05T08:30:00Z","producer":"parcel-service",
             "correlationId":"c1d2e3f4-0a1b-4c2d-8e3f-4a5b6c7d8e9f","aggregateId":"%s",
             "data":{"parcelId":"%s","trackingNo":"SD260002XYZ","customerId":"7e2f9a10-3c5d-4b8a-9e61-0d4f2a8c6b33",
                     "reason":"Customer changed their mind"}}
            """.formatted(PARCEL_ID, PARCEL_ID);

    @Test
    @DisplayName("parcel.created as the Parcel service sends it: the body is read from data")
    void parcelCreatedBodyIsReadFromData() throws Exception {
        EventEnvelope envelope = mapper.readValue(PARCEL_CREATED, EventEnvelope.class);

        assertThat(envelope.isValid()).isTrue();
        assertThat(envelope.eventId()).isEqualTo(UUID.fromString("0b9c1f0e-4a39-4c6e-9d63-2f8b6f0f7a11"));
        assertThat(envelope.eventType()).isEqualTo("parcel.created");
        assertThat(envelope.occurredAt()).isEqualTo(Instant.parse("2026-11-05T08:00:00.123456Z"));
        assertThat(envelope.correlationId()).isEqualTo("b41d0c2e-6a7f-4c55-9f0e-1c2d3e4f5a6b");
        assertThat(envelope.data())
                .containsEntry("parcelId", PARCEL_ID)
                .containsEntry("trackingNo", "SD260001ABC")
                .containsEntry("merchantId", MERCHANT_ID)
                .containsEntry("pickupZoneId", "22222222-2222-2222-2222-222222222221")
                .containsEntry("dropoffZoneId", "22222222-2222-2222-2222-222222222222")
                .containsEntry("fee", "450.00");
    }

    @Test
    @DisplayName("parcel.status.delivered: nested objects in data are kept")
    @SuppressWarnings("unchecked")
    void statusEventKeepsNestedData() throws Exception {
        EventEnvelope envelope = mapper.readValue(PARCEL_DELIVERED, EventEnvelope.class);

        assertThat(envelope.isValid()).isTrue();
        assertThat(envelope.data()).containsEntry("parcelId", PARCEL_ID).containsEntry("courierId", COURIER_ID)
                .containsEntry("toStatus", "DELIVERED");
        assertThat((Map<String, Object>) envelope.data().get("pricing")).containsKey("totalAmount");
    }

    @Test
    @DisplayName("parcel.cancelled as the Parcel service sends it")
    void cancelledBodyIsReadFromData() throws Exception {
        EventEnvelope envelope = mapper.readValue(PARCEL_CANCELLED, EventEnvelope.class);

        assertThat(envelope.isValid()).isTrue();
        assertThat(envelope.data()).containsEntry("parcelId", PARCEL_ID).containsEntry("reason", "Customer changed their mind");
    }

    @Test
    @DisplayName("Dispatch repeats the body under the legacy payload key: data is used")
    void dispatchEnvelopeWithBothKeys() throws Exception {
        String json = """
                {"eventId":"7c1e9a52-0f4b-4a52-9d3e-2b8f0f1c6a11","eventType":"parcel.assigned","version":1,
                 "occurredAt":"2026-11-05T08:15:00Z","producer":"dispatch-service","correlationId":"corr-1",
                 "aggregateId":"%s",
                 "data":{"parcelId":"%s","courierId":"%s","strategy":"MANUAL","assignedBy":"d1111111-2222-4333-8444-555555555555"},
                 "payload":{"parcelId":"%s","courierId":"%s","strategy":"MANUAL","assignedBy":"d1111111-2222-4333-8444-555555555555"}}
                """.formatted(PARCEL_ID, PARCEL_ID, COURIER_ID, PARCEL_ID, COURIER_ID);

        EventEnvelope envelope = mapper.readValue(json, EventEnvelope.class);

        assertThat(envelope.data()).containsEntry("parcelId", PARCEL_ID).containsEntry("courierId", COURIER_ID);
    }

    @Test
    @DisplayName("When data and the legacy payload differ, data wins")
    void dataWinsOverPayload() throws Exception {
        String json = """
                {"eventId":"7c1e9a52-0f4b-4a52-9d3e-2b8f0f1c6a11","eventType":"parcel.created",
                 "occurredAt":"2026-11-05T08:15:00Z",
                 "payload":{"parcelId":"11111111-1111-1111-1111-111111111111"},
                 "data":{"parcelId":"%s"}}
                """.formatted(PARCEL_ID);

        EventEnvelope envelope = mapper.readValue(json, EventEnvelope.class);

        assertThat(envelope.data()).containsEntry("parcelId", PARCEL_ID);
    }

    @Test
    @DisplayName("An envelope that only has the old payload field is still read (fallback)")
    void payloadIsAFallback() throws Exception {
        String json = """
                {"eventId":"7c1e9a52-0f4b-4a52-9d3e-2b8f0f1c6a11","eventType":"parcel.created",
                 "occurredAt":"2026-11-05T08:15:00Z","correlationId":"corr-1",
                 "payload":{"parcelId":"%s"}}
                """.formatted(PARCEL_ID);

        EventEnvelope envelope = mapper.readValue(json, EventEnvelope.class);

        assertThat(envelope.data()).containsEntry("parcelId", PARCEL_ID);
        assertThat(envelope.payload()).isSameAs(envelope.data());
    }

    @Test
    @DisplayName("Fields Reporting does not use (version, producer, aggregateId, future fields) are ignored")
    void unknownFieldsAreIgnored() throws Exception {
        String json = """
                {"eventId":"7c1e9a52-0f4b-4a52-9d3e-2b8f0f1c6a11","eventType":"parcel.created","version":2,
                 "occurredAt":"2026-11-05T08:15:00Z","producer":"parcel-service","correlationId":"corr-1",
                 "aggregateId":"%s","traceparent":"00-abc-def-01","data":{"parcelId":"%s","somethingNew":{"a":1}}}
                """.formatted(PARCEL_ID, PARCEL_ID);

        EventEnvelope envelope = mapper.readValue(json, EventEnvelope.class);

        assertThat(envelope.isValid()).isTrue();
        assertThat(envelope.data()).containsEntry("parcelId", PARCEL_ID);
    }

    @Test
    @DisplayName("occurredAt as epoch seconds (a mapper without ISO dates) is read as well")
    void numericOccurredAt() throws Exception {
        String json = """
                {"eventId":"7c1e9a52-0f4b-4a52-9d3e-2b8f0f1c6a11","eventType":"parcel.created",
                 "occurredAt":1793865600.250000000,"data":{"parcelId":"%s"}}
                """.formatted(PARCEL_ID);

        EventEnvelope envelope = mapper.readValue(json, EventEnvelope.class);

        assertThat(envelope.occurredAt()).isEqualTo(Instant.parse("2026-11-05T08:00:00.250Z"));
    }

    @Test
    @DisplayName("An envelope without any body has no data; the handler rejects it, the envelope itself stays valid")
    void noBody() throws Exception {
        String json = """
                {"eventId":"7c1e9a52-0f4b-4a52-9d3e-2b8f0f1c6a11","eventType":"parcel.created",
                 "occurredAt":"2026-11-05T08:15:00Z"}
                """;

        EventEnvelope envelope = mapper.readValue(json, EventEnvelope.class);

        assertThat(envelope.isValid()).isTrue();
        assertThat(envelope.data()).isNull();
    }

    @Test
    @DisplayName("The five-argument constructor used by tests and fixtures still works")
    void canonicalConstructor() {
        EventEnvelope envelope = new EventEnvelope(UUID.randomUUID(), "parcel.created", Instant.now(), "c",
                Map.of("parcelId", PARCEL_ID));

        assertThat(envelope.data()).containsEntry("parcelId", PARCEL_ID);
    }
}
