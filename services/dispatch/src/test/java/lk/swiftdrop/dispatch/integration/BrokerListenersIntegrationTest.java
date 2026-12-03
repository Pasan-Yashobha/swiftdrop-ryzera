package lk.swiftdrop.dispatch.integration;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.dispatch.config.RabbitConfig;
import lk.swiftdrop.dispatch.domain.Assignment;
import lk.swiftdrop.dispatch.domain.AssignmentStatus;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.Message;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** H-07 and M-12 with real queues: acknowledgements, retries, the dead letter queues, and the parcel events. */
class BrokerListenersIntegrationTest extends AbstractDispatchIntegrationTest {

    private static final Duration PATIENCE = Duration.ofSeconds(30);

    private final UUID parcelId = UUID.randomUUID();
    private final UUID courierId = UUID.randomUUID();

    @Test
    @DisplayName("Availability events are acknowledged: far more than the prefetch window of 10 are consumed")
    void availabilityEventsAreAcknowledged() {
        List<UUID> couriers = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            couriers.add(UUID.randomUUID());
        }
        UUID zone = UUID.randomUUID();
        for (UUID id : couriers) {
            publish(RabbitConfig.ROUTING_KEY_COURIER_AVAILABILITY, availabilityEvent(id, true, zone));
        }

        await().atMost(PATIENCE).untilAsserted(() -> assertThat(workloadRepository.count()).isEqualTo(25));
        assertThat(workloadRepository.findAll()).allSatisfy(workload -> {
            assertThat(workload.isAvailable()).isTrue();
            assertThat(workload.getZoneId()).isEqualTo(zone);
            assertThat(workload.getActiveDeliveries()).isZero();
        });
        // nothing is left unacknowledged on the broker either
        await().atMost(PATIENCE).untilAsserted(() -> assertThat(queueMessages(RabbitConfig.COURIER_QUEUE)).isZero());
    }

    @Test
    @DisplayName("A later availability event changes the courier but keeps the load Dispatch counted")
    void availabilityChangeKeepsTheLoad() {
        courier(courierId, 3);

        publish(RabbitConfig.ROUTING_KEY_COURIER_AVAILABILITY, availabilityEvent(courierId, false, null));

        await().atMost(PATIENCE).untilAsserted(() -> assertThat(workload(courierId).isAvailable()).isFalse());
        assertThat(workload(courierId).getActiveDeliveries()).isEqualTo(3);
    }

    @Test
    @DisplayName("Poison messages are retried, then land in the dead letter queue; the consumer carries on")
    void poisonMessagesAreDeadLettered() {
        String notJson = "this is not json";
        String noAvailability = "{\"courierId\":\"" + courierId + "\"}";
        publish(RabbitConfig.ROUTING_KEY_COURIER_AVAILABILITY, notJson);
        publish(RabbitConfig.ROUTING_KEY_COURIER_AVAILABILITY, noAvailability);

        Message first = rabbitTemplate.receive(RabbitConfig.COURIER_DLQ, PATIENCE.toMillis());
        Message second = rabbitTemplate.receive(RabbitConfig.COURIER_DLQ, PATIENCE.toMillis());

        assertThat(first).as("first dead letter").isNotNull();
        assertThat(second).as("second dead letter").isNotNull();
        assertThat(List.of(readBody(first), readBody(second))).containsExactlyInAnyOrder(notJson, noAvailability);
        assertThat(workloadRepository.count()).isZero();

        // a good message after the poison ones is still consumed
        publish(RabbitConfig.ROUTING_KEY_COURIER_AVAILABILITY, availabilityEvent(courierId, true, null));
        await().atMost(PATIENCE).untilAsserted(() -> assertThat(workloadRepository.findById(courierId)).isPresent());
        await().atMost(PATIENCE).untilAsserted(() -> assertThat(queueMessages(RabbitConfig.COURIER_QUEUE)).isZero());
    }

    @Test
    @DisplayName("parcel.status.delivered closes the assignment and gives the courier's capacity back, also when repeated")
    void deliveredReleasesTheCapacity() {
        UUID otherParcel = UUID.randomUUID();
        UUID otherCourier = UUID.randomUUID();
        courier(courierId, 0);
        courier(otherCourier, 0);
        assignmentService.assignManual(parcelId, courierId, DISPATCHER);
        assignmentService.assignManual(otherParcel, otherCourier, DISPATCHER);
        assertThat(workload(courierId).getActiveDeliveries()).isEqualTo(1);

        publish("parcel.status.delivered", parcelEvent("parcel.status.delivered", parcelId));
        await().atMost(PATIENCE).untilAsserted(() -> assertThat(assignmentOf(parcelId).getStatus()).isEqualTo(AssignmentStatus.COMPLETED));
        assertThat(workload(courierId).getActiveDeliveries()).isZero();

        // delivery is at least once: the duplicate must not release capacity a second time. The next event in the
        // queue proves that the duplicate has been handled.
        publish("parcel.status.delivered", parcelEvent("parcel.status.delivered", parcelId));
        publish("parcel.status.delivered", parcelEvent("parcel.status.delivered", otherParcel));
        await().atMost(PATIENCE).untilAsserted(() -> assertThat(assignmentOf(otherParcel).getStatus()).isEqualTo(AssignmentStatus.COMPLETED));
        assertThat(workload(courierId).getActiveDeliveries()).isZero();
        assertThat(workload(otherCourier).getActiveDeliveries()).isZero();
    }

    @Test
    @DisplayName("parcel.cancelled closes the assignment as CANCELLED")
    void cancelledReleasesTheCapacity() {
        courier(courierId, 0);
        assignmentService.assignManual(parcelId, courierId, DISPATCHER);

        publish("parcel.cancelled", parcelEvent("parcel.cancelled", parcelId));

        await().atMost(PATIENCE).untilAsserted(() -> assertThat(assignmentOf(parcelId).getStatus()).isEqualTo(AssignmentStatus.CANCELLED));
        assertThat(workload(courierId).getActiveDeliveries()).isZero();
    }

    @Test
    @DisplayName("A rescheduled parcel can be dispatched again once its assignment is closed")
    void rescheduledParcelCanBeAssignedAgain() {
        UUID secondCourier = UUID.randomUUID();
        courier(courierId, 0);
        courier(secondCourier, 0);
        assignmentService.assignManual(parcelId, courierId, DISPATCHER);

        publish("parcel.status.rescheduled", parcelEvent("parcel.status.rescheduled", parcelId));
        await().atMost(PATIENCE).untilAsserted(() -> assertThat(assignmentOf(parcelId).getStatus()).isEqualTo(AssignmentStatus.CANCELLED));

        assignmentService.assignManual(parcelId, secondCourier, DISPATCHER);

        assertThat(assignmentRepository.findByParcelIdAndStatus(parcelId, AssignmentStatus.ACTIVE))
                .get().extracting(Assignment::getCourierId).isEqualTo(secondCourier);
        assertThat(workload(courierId).getActiveDeliveries()).isZero();
        assertThat(workload(secondCourier).getActiveDeliveries()).isEqualTo(1);
    }

    @Test
    @DisplayName("Events about parcels Dispatch never assigned, and other parcel events, change nothing and are not dead-lettered")
    void unrelatedParcelEventsAreHarmless() {
        courier(courierId, 2);

        publish("parcel.status.delivered", parcelEvent("parcel.status.delivered", UUID.randomUUID()));
        publish("parcel.cancelled", parcelEvent("parcel.cancelled", UUID.randomUUID()));

        await().atMost(PATIENCE).untilAsserted(() -> assertThat(queueMessages(RabbitConfig.PARCEL_QUEUE)).isZero());
        assertThat(rabbitTemplate.receive(RabbitConfig.PARCEL_DLQ, 500)).isNull();
        assertThat(workload(courierId).getActiveDeliveries()).isEqualTo(2);
    }

    @Test
    @DisplayName("A broken parcel event is dead-lettered to dispatch.parcel.q.dlq")
    void brokenParcelEventsAreDeadLettered() {
        String broken = "{\"eventType\":\"parcel.status.delivered\",\"data\":{\"parcelId\":\"PCL-000123\"}}";
        publish("parcel.status.delivered", broken);

        Message deadLetter = rabbitTemplate.receive(RabbitConfig.PARCEL_DLQ, PATIENCE.toMillis());

        assertThat(deadLetter).as("dead letter").isNotNull();
        assertThat(readBody(deadLetter)).isEqualTo(broken);
    }

    @Test
    @DisplayName("The queues, dead letter queues and bindings are the ones of docs/events/catalogue.md and infra/rabbitmq/definitions.json")
    void topologyMatchesTheCatalogue() throws Exception {
        for (String[] queue : new String[][] {
                {RabbitConfig.COURIER_QUEUE, RabbitConfig.COURIER_DLQ},
                {RabbitConfig.PARCEL_QUEUE, RabbitConfig.PARCEL_DLQ}}) {
            JsonNode work = management("/api/queues/%2F/" + queue[0]);
            assertThat(work.get("durable").asBoolean()).isTrue();
            assertThat(work.get("auto_delete").asBoolean()).isFalse();
            assertThat(work.get("arguments").get("x-dead-letter-exchange").asText()).isEqualTo("swiftdrop.dlx");
            assertThat(work.get("arguments").get("x-dead-letter-routing-key").asText()).isEqualTo(queue[1]);
            assertThat(work.get("arguments").size()).isEqualTo(2);

            JsonNode dead = management("/api/queues/%2F/" + queue[1]);
            assertThat(dead.get("durable").asBoolean()).isTrue();
            assertThat(dead.get("arguments").size()).isZero();
            assertThat(routingKeys("swiftdrop.dlx", queue[1])).containsExactly(queue[1]);
        }
        assertThat(routingKeys("swiftdrop.events", RabbitConfig.COURIER_QUEUE)).containsExactly("courier.availability.changed");
        assertThat(routingKeys("swiftdrop.events", RabbitConfig.PARCEL_QUEUE)).containsExactlyInAnyOrder(
                "parcel.status.delivered", "parcel.status.failed", "parcel.status.rescheduled",
                "parcel.status.returned", "parcel.cancelled");
        assertThat(management("/api/exchanges/%2F/swiftdrop.events").get("type").asText()).isEqualTo("topic");
        assertThat(management("/api/exchanges/%2F/swiftdrop.dlx").get("type").asText()).isEqualTo("direct");
    }

    private Assignment assignmentOf(UUID parcel) {
        return assignmentRepository.findByParcelIdOrderByAssignedAtDesc(parcel).get(0);
    }

    private String availabilityEvent(UUID courier, boolean available, UUID zone) {
        return """
                {"eventId":"%s","eventType":"courier.availability.changed","version":1,"occurredAt":"%s",
                 "producer":"courier-service","correlationId":"it","aggregateId":"%s",
                 "data":{"courierId":"%s","available":%s%s}}"""
                .formatted(UUID.randomUUID(), Instant.now(), courier, courier, available,
                        zone == null ? "" : ",\"zoneId\":\"" + zone + "\"");
    }

    private String parcelEvent(String eventType, UUID parcel) {
        return """
                {"eventId":"%s","eventType":"%s","version":1,"occurredAt":"%s","producer":"parcel-service",
                 "correlationId":"it","aggregateId":"%s",
                 "data":{"parcelId":"%s","trackingNo":"SD24000123","fromStatus":"OUT_FOR_DELIVERY","toStatus":"X",
                         "courierId":"%s","customerId":"USR-2201"}}"""
                .formatted(UUID.randomUUID(), eventType, Instant.now(), parcel, parcel, courierId);
    }

    /** Ready plus unacknowledged messages, as the management API reports them. */
    private int queueMessages(String queue) throws Exception {
        return management("/api/queues/%2F/" + queue).path("messages").asInt(0);
    }

    private List<String> routingKeys(String exchange, String queue) throws Exception {
        List<String> keys = new ArrayList<>();
        management("/api/bindings/%2F/e/" + exchange + "/q/" + queue).forEach(binding -> keys.add(binding.get("routing_key").asText()));
        return keys;
    }

    private JsonNode management(String path) throws Exception {
        String credentials = Infrastructure.RABBIT.getAdminUsername() + ":" + Infrastructure.RABBIT.getAdminPassword();
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://" + Infrastructure.RABBIT.getHost() + ":"
                        + Infrastructure.RABBIT.getHttpPort() + path))
                .header("Authorization", "Basic " + Base64.getEncoder().encodeToString(credentials.getBytes(StandardCharsets.UTF_8)))
                .GET().build();
        HttpResponse<String> response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as("GET %s", path).isEqualTo(200);
        return objectMapper.readTree(response.body());
    }
}
