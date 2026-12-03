package lk.swiftdrop.dispatch.integration;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;
import lk.swiftdrop.dispatch.common.NotFoundException;
import lk.swiftdrop.dispatch.common.ServiceUnavailableException;
import lk.swiftdrop.dispatch.domain.Assignment;
import lk.swiftdrop.dispatch.domain.AssignmentStatus;
import lk.swiftdrop.dispatch.domain.CourierWorkload;
import lk.swiftdrop.dispatch.domain.StrategyType;
import lk.swiftdrop.dispatch.dto.AutoAssignResponse;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer.Request;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer.Response;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** H-04: Dispatch against Parcel's internal API as Parcel's controllers define it (token, response shapes, PATCH). */
class ParcelContractIntegrationTest extends AbstractDispatchIntegrationTest {

    @Autowired
    private DataSource dataSource;

    @Test
    @DisplayName("Auto-assign of several parcels reads Parcel's queue, writes every assignment back and does not throw")
    void autoAssignSeveralParcels() throws Exception {
        UUID p1 = UUID.randomUUID();
        UUID p2 = UUID.randomUUID();
        UUID p3 = UUID.randomUUID();
        UUID rescheduled = UUID.randomUUID();
        Infrastructure.PARCEL.respondWith(request -> {
            if (!INTERNAL_TOKEN.equals(request.header("X-Internal-Token"))) {
                return Response.json(401, "{\"code\":\"UNAUTHENTICATED\"}");
            }
            if (request.method().equals("PATCH")) {
                return Response.noContent();
            }
            return switch (request.query()) {
                case "status=CREATED" -> Response.json(200, "[" + parcel(p1, "2026-11-01T10:00:00Z") + ","
                        + parcel(p2, "2026-11-01T11:00:00Z") + "," + parcel(p3, "2026-11-01T12:00:00Z") + "]");
                case "status=RESCHEDULED" -> Response.json(200, "[" + parcel(rescheduled, "2026-10-30T09:00:00Z") + "]");
                default -> Response.json(400, "{}");
            };
        });
        UUID courierA = UUID.randomUUID();
        UUID courierB = UUID.randomUUID();
        courier(courierA, 0);
        courier(courierB, 0);

        AutoAssignResponse result = assignmentService.autoAssign(List.of(p1, p2, p3, rescheduled),
                StrategyType.LEAST_LOADED, DISPATCHER);

        assertThat(result.skipped()).isEmpty();
        assertThat(result.assigned()).extracting(AutoAssignResponse.AssignedItem::parcelId)
                .containsExactly(rescheduled, p1, p2, p3); // oldest first

        List<Request> patches = Infrastructure.PARCEL.requests().stream()
                .filter(request -> request.method().equals("PATCH")).toList();
        assertThat(patches).hasSize(4).allSatisfy(request -> {
            assertThat(request.header("X-Internal-Token")).isEqualTo(INTERNAL_TOKEN);
            JsonNode body = objectMapper.readTree(request.body());
            assertThat(body.get("status").asText()).isEqualTo("ASSIGNED");
            assertThat(body.get("source").asText()).isEqualTo("DISPATCH");
            assertThat(body.get("courierId").asText()).isIn(courierA.toString(), courierB.toString());
        });
        assertThat(patches).extracting(Request::path).containsExactlyInAnyOrder(
                "/internal/parcels/" + p1 + "/status", "/internal/parcels/" + p2 + "/status",
                "/internal/parcels/" + p3 + "/status", "/internal/parcels/" + rescheduled + "/status");

        assertThat(assignmentRepository.findAll()).hasSize(4).allMatch(a -> a.getStatus() == AssignmentStatus.ACTIVE);
        assertThat(workload(courierA).getActiveDeliveries()).isEqualTo(2);
        assertThat(workload(courierB).getActiveDeliveries()).isEqualTo(2);
        assertThat(outboxRepository.count()).isEqualTo(4);
    }

    @Test
    @DisplayName("The queue shown to dispatchers is Parcel's queue without the parcels that already have an assignment")
    void queueComesFromParcel() {
        UUID waiting = UUID.randomUUID();
        UUID taken = UUID.randomUUID();
        Infrastructure.PARCEL.respondWith(request -> request.query().equals("status=CREATED")
                ? Response.json(200, "[" + parcel(waiting, "2026-11-01T10:00:00Z") + "," + parcel(taken, "2026-11-01T11:00:00Z") + "]")
                : Response.json(200, "[]"));
        UUID courierId = UUID.randomUUID();
        courier(courierId, 0);
        assignmentRepository.saveAndFlush(Assignment.createActive(taken, courierId, StrategyType.MANUAL, DISPATCHER));

        assertThat(assignmentService.getUnassignedParcels(null, null, 0, 50))
                .extracting(parcel -> parcel.parcelId()).containsExactly(waiting);
    }

    @Test
    @DisplayName("Parcel failing is a clear 503 error: no demo parcels, no demo couriers")
    void parcelDownIsAnErrorNotDemoData() {
        Infrastructure.PARCEL.respondWith(request -> Response.json(503, "{}"));

        assertThatThrownBy(() -> assignmentService.getUnassignedParcels(null, null, 0, 50))
                .isInstanceOf(ServiceUnavailableException.class);
        assertThat(assignmentService.getCourierWorkloads()).isEmpty();
        assertThat(workloadRepository.count()).isZero();
    }

    @Test
    @DisplayName("A manual assignment of a parcel that Parcel does not know leaves nothing behind")
    void unknownParcelLeavesNothingBehind() {
        UUID parcelId = UUID.randomUUID();
        UUID courierId = UUID.randomUUID();
        courier(courierId, 0);
        Infrastructure.PARCEL.respondWith(request -> Response.json(404, "{\"code\":\"PARCEL_NOT_FOUND\"}"));

        assertThatThrownBy(() -> assignmentService.assignManual(parcelId, courierId, DISPATCHER))
                .isInstanceOf(NotFoundException.class);

        assertThat(assignmentRepository.count()).isZero();
        assertThat(workload(courierId).getActiveDeliveries()).isZero();
        assertThat(outboxRepository.count()).isZero();
    }

    @Test
    @DisplayName("The V2 migration removes the demo couriers of older versions but keeps the real ones")
    void demoCouriersAreCleanedUp() {
        UUID demoWithoutHistory = UUID.fromString("c0000001-0000-0000-0000-000000000001");
        UUID demoWithHistory = UUID.fromString("c0000002-0000-0000-0000-000000000002");
        UUID real = UUID.randomUUID();
        courier(demoWithoutHistory, 2);
        courier(demoWithHistory, 4);
        courier(real, 1);
        assignmentRepository.saveAndFlush(Assignment.createActive(UUID.randomUUID(), demoWithHistory, StrategyType.MANUAL, DISPATCHER));

        new ResourceDatabasePopulator(new ClassPathResource("db/migration/V2__remove_demo_couriers.sql")).execute(dataSource);

        assertThat(workloadRepository.findById(demoWithoutHistory)).isEmpty();
        CourierWorkload kept = workload(demoWithHistory);
        assertThat(kept.isAvailable()).isFalse();
        assertThat(workload(real).isAvailable()).isTrue();
        assertThat(workload(real).getActiveDeliveries()).isEqualTo(1);
    }

    /** The shape of Parcel's UnassignedParcelResponse (pickupZone is always null at the moment). */
    private static String parcel(UUID id, String createdAt) {
        return "{\"parcelId\":\"" + id + "\",\"trackingNumber\":\"SD" + id.toString().substring(0, 6)
                + "\",\"pickupZone\":null,\"pickupArea\":\"Colombo\",\"size\":\"SMALL\",\"weight\":1.5,\"createdAt\":\""
                + Instant.parse(createdAt) + "\"}";
    }
}
