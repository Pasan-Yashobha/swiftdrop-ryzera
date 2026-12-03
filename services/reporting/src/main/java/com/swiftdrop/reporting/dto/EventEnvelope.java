package com.swiftdrop.reporting.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/**
 * Incoming event envelope from RabbitMQ (docs/events/envelope.schema.json). Fields this service does not use
 * ({@code version}, {@code producer}, {@code aggregateId}, ...) and fields added later are ignored.
 *
 * <pre>
 * {
 *   "eventId":       "uuid",
 *   "eventType":     "parcel.status.delivered",
 *   "version":       1,
 *   "occurredAt":    "2026-11-05T09:40:00Z",
 *   "producer":      "parcel-service",
 *   "correlationId": "uuid",
 *   "aggregateId":   "parcel id",
 *   "data":          { ... }
 * }
 * </pre>
 *
 * The body is {@code data}. The pre-contract name {@code payload}, which Dispatch still repeats next to
 * {@code data}, is only read when {@code data} is absent.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record EventEnvelope(
        UUID                eventId,
        String              eventType,
        Instant             occurredAt,
        String              correlationId,
        Map<String, Object> data
) {

    @JsonCreator
    public EventEnvelope(
            @JsonProperty("eventId")       UUID                eventId,
            @JsonProperty("eventType")     String              eventType,
            @JsonProperty("occurredAt")    Instant             occurredAt,
            @JsonProperty("correlationId") String              correlationId,
            @JsonProperty("data")          Map<String, Object> data,
            @JsonProperty("payload")       Map<String, Object> legacyPayload
    ) {
        this(eventId, eventType, occurredAt, correlationId, data != null ? data : legacyPayload);
    }

    /** The event body under its old name; same as {@link #data()}. */
    public Map<String, Object> payload() {
        return data;
    }

    /** True when the envelope is considered valid for processing. */
    public boolean isValid() {
        return eventId != null
            && eventType != null && !eventType.isBlank()
            && occurredAt != null;
    }
}
