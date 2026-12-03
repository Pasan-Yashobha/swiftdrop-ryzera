package lk.swiftdrop.audit;

import lk.swiftdrop.audit.domain.AuditEntry;
import lk.swiftdrop.audit.messaging.EventEnvelope;
import lk.swiftdrop.audit.service.DetailsSanitizer;
import lk.swiftdrop.audit.service.EventMapper;
import lk.swiftdrop.audit.service.InvalidEventException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class EventMapperTest {

    private final EventMapper mapper = new EventMapper(new DetailsSanitizer());

    private static EventEnvelope event(String id, String type, Map<String, Object> data) {
        return event("merchant-service", id, type, "m-1", data);
    }

    private static EventEnvelope event(String producer, String id, String type, String aggregateId,
                                       Map<String, Object> data) {
        return new EventEnvelope(id, type, 1, Instant.parse("2026-11-10T08:30:00.123456789Z"),
                producer, "corr-1", aggregateId, data);
    }

    @Test
    void merchantApprovedBecomesAnAuditEntry() {
        UUID id = UUID.randomUUID();

        AuditEntry entry = mapper.map(event(id.toString(), "merchant.approved",
                Map.of("merchantId", "m-1", "decidedBy", "admin-7", "contactEmail", "x@y.z")));

        assertThat(entry.eventId()).isEqualTo(id);
        assertThat(entry.action()).isEqualTo("MERCHANT_APPROVED");
        assertThat(entry.entityType()).isEqualTo("MERCHANT");
        assertThat(entry.entityId()).isEqualTo("m-1");
        assertThat(entry.actorId()).isEqualTo("admin-7");
        assertThat(entry.correlationId()).isEqualTo("corr-1");
        assertThat(entry.producer()).isEqualTo("merchant-service");
        assertThat(entry.details()).containsEntry("merchantId", "m-1").doesNotContainKey("contactEmail");
    }

    @Test
    void timestampIsKeptToMicrosecondsOnly() {
        AuditEntry entry = mapper.map(event(UUID.randomUUID().toString(), "user.locked", Map.of()));

        assertThat(entry.occurredAt()).isEqualTo(Instant.parse("2026-11-10T08:30:00.123456Z"));
    }

    @Test
    void eventIdThatIsNotAUuidGivesAStableUuid() {
        UUID first = mapper.map(event("evt-42", "user.locked", Map.of())).eventId();
        UUID second = mapper.map(event("evt-42", "user.locked", Map.of())).eventId();

        assertThat(first).isEqualTo(second);
    }

    @Test
    void actorIsEmptyWhenTheEventDoesNotSayWhoDidIt() {
        AuditEntry entry = mapper.map(event(UUID.randomUUID().toString(), "webhook.delivery.exhausted", Map.of()));

        assertThat(entry.actorId()).isNull();
        assertThat(entry.action()).isEqualTo("WEBHOOK_DELIVERY_EXHAUSTED");
    }

    @Test
    void eventWithoutTypeOrIdIsRejected() {
        assertThatThrownBy(() -> mapper.map(event(UUID.randomUUID().toString(), " ", Map.of())))
                .isInstanceOf(InvalidEventException.class);
        assertThatThrownBy(() -> mapper.map(event(null, "user.locked", Map.of())))
                .isInstanceOf(InvalidEventException.class);
        assertThatThrownBy(() -> mapper.map(null)).isInstanceOf(InvalidEventException.class);
    }

    // ---- M-06: events whose actor field has its own name

    @Test
    void parcelAssignedHasTheAssigningUserAsActor() {
        AuditEntry entry = mapper.map(event("dispatch-service", UUID.randomUUID().toString(), "parcel.assigned", "p-1",
                Map.of("parcelId", "p-1", "courierId", "c-9", "strategy", "MANUAL",
                        "assignedBy", "d1111111-2222-4333-8444-555555555555")));

        assertThat(entry.actorId()).isEqualTo("d1111111-2222-4333-8444-555555555555");
        assertThat(entry.action()).isEqualTo("PARCEL_ASSIGNED");
        assertThat(entry.entityType()).isEqualTo("PARCEL");
        assertThat(entry.entityId()).isEqualTo("p-1");
        assertThat(entry.details()).containsEntry("courierId", "c-9").containsEntry("strategy", "MANUAL");
    }

    @Test
    void parcelReassignedHasTheReassigningUserAsActor() {
        AuditEntry entry = mapper.map(event("dispatch-service", UUID.randomUUID().toString(), "parcel.reassigned", "p-1",
                Map.of("parcelId", "p-1", "newCourierId", "c-2", "oldCourierId", "c-1", "reassignedBy", "dispatcher-3")));

        assertThat(entry.actorId()).isEqualTo("dispatcher-3");
    }

    @Test
    void webhookDeliveryReplayedHasTheReplayingUserAsActor() {
        AuditEntry entry = mapper.map(event("webhook-service", UUID.randomUUID().toString(),
                "webhook.delivery.replayed", "d-1",
                Map.of("deliveryId", "d-1", "merchantId", "m-1", "eventId", "e-1", "eventType", "parcel.created",
                        "replayedBy", "a0000001-0000-0000-0000-000000000001", "status", "DELIVERED")));

        assertThat(entry.actorId()).isEqualTo("a0000001-0000-0000-0000-000000000001");
        assertThat(entry.action()).isEqualTo("WEBHOOK_DELIVERY_REPLAYED");
        assertThat(entry.entityType()).isEqualTo("WEBHOOK");
        assertThat(entry.entityId()).isEqualTo("d-1");
        assertThat(entry.details()).containsEntry("status", "DELIVERED").containsEntry("merchantId", "m-1");
    }

    @Test
    void anExplicitActorIdWinsOverTheFieldsWithOtherNames() {
        AuditEntry entry = mapper.map(event(UUID.randomUUID().toString(), "parcel.assigned",
                Map.of("actorId", "admin-1", "assignedBy", "dispatcher-3", "userId", "u-5")));

        assertThat(entry.actorId()).isEqualTo("admin-1");
    }

    // ---- the events Identity publishes (audit.q is bound to user.#)

    static Stream<Arguments> identityEvents() {
        return Stream.of(
                Arguments.of("user.registered", Map.<String, Object>of("userId", "u-1", "role", "CUSTOMER",
                        "method", "PASSWORD"), "u-1", null,
                        Map.of("userId", "u-1", "role", "CUSTOMER", "method", "PASSWORD")),
                Arguments.of("user.registered", Map.<String, Object>of("userId", "u-1", "role", "MERCHANT",
                        "method", "GOOGLE"), "u-1", null,
                        Map.of("role", "MERCHANT", "method", "GOOGLE")),
                Arguments.of("user.locked", Map.<String, Object>of("userId", "u-1", "failedAttempts", 5,
                        "lockedUntil", "2026-11-10T09:00:00Z"), "u-1", null,
                        Map.of("failedAttempts", "5", "lockedUntil", "2026-11-10T09:00:00Z")),
                Arguments.of("user.unlocked", Map.<String, Object>of("userId", "u-1", "actorId", "admin-1",
                        "actorRole", "ADMIN"), "admin-1", "ADMIN",
                        Map.of("userId", "u-1", "actorId", "admin-1", "actorRole", "ADMIN")),
                Arguments.of("user.role_changed", Map.<String, Object>of("userId", "u-1", "actorId", "admin-1",
                        "actorRole", "ADMIN", "previousRole", "CUSTOMER", "newRole", "DISPATCHER"), "admin-1", "ADMIN",
                        Map.of("userId", "u-1", "previousRole", "CUSTOMER", "newRole", "DISPATCHER")),
                Arguments.of("user.deleted", Map.<String, Object>of("userId", "u-1", "actorId", "admin-1",
                        "actorRole", "ADMIN"), "admin-1", "ADMIN", Map.of("userId", "u-1")),
                Arguments.of("user.password_changed", Map.<String, Object>of("userId", "u-1"), "u-1", null,
                        Map.of("userId", "u-1")),
                Arguments.of("user.password_reset", Map.<String, Object>of("userId", "u-1"), "u-1", null,
                        Map.of("userId", "u-1")));
    }

    @ParameterizedTest
    @MethodSource("identityEvents")
    void identityEventsAreMappedWithAnActorAndTheUsefulFields(String type, Map<String, Object> data, String actor,
                                                              String actorRole, Map<String, String> details) {
        UUID id = UUID.randomUUID();

        AuditEntry entry = mapper.map(event("identity-service", id.toString(), type, "u-1", data));

        assertThat(entry.eventId()).isEqualTo(id);
        assertThat(entry.action()).isEqualTo(type.toUpperCase(Locale.ROOT).replace('.', '_'));
        assertThat(entry.entityType()).isEqualTo("USER");
        assertThat(entry.entityId()).isEqualTo("u-1");
        assertThat(entry.producer()).isEqualTo("identity-service");
        assertThat(entry.actorId()).isEqualTo(actor);
        assertThat(entry.actorRole()).isEqualTo(actorRole);
        assertThat(entry.details()).containsAllEntriesOf(details);
    }

    @Test
    void anActionOnAUserByAnAdminIsAttributedToTheAdminNotToTheUser() {
        AuditEntry entry = mapper.map(event("identity-service", UUID.randomUUID().toString(), "user.deleted", "u-1",
                Map.of("userId", "u-1", "actorId", "admin-1", "actorRole", "ADMIN")));

        assertThat(entry.actorId()).isEqualTo("admin-1");
        assertThat(entry.entityId()).isEqualTo("u-1");
        assertThat(entry.details()).containsEntry("userId", "u-1");
    }
}
