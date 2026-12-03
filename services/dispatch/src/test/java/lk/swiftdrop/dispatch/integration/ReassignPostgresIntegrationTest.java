package lk.swiftdrop.dispatch.integration;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.dispatch.common.ConflictException;
import lk.swiftdrop.dispatch.domain.Assignment;
import lk.swiftdrop.dispatch.domain.AssignmentStatus;
import lk.swiftdrop.dispatch.domain.OutboxEvent;
import lk.swiftdrop.dispatch.domain.StrategyType;
import lk.swiftdrop.dispatch.dto.AssignmentResponse;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer.Response;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** H-06: reassigning on PostgreSQL, where the partial unique index allows one ACTIVE assignment per parcel. */
class ReassignPostgresIntegrationTest extends AbstractDispatchIntegrationTest {

    private final UUID parcelId = UUID.randomUUID();
    private final UUID courierA = UUID.randomUUID();
    private final UUID courierB = UUID.randomUUID();

    @Test
    @DisplayName("The real schema has the unique index on active assignments, so this test class can see the bug")
    void onlyOneActiveAssignmentPerParcel() {
        assignmentRepository.saveAndFlush(Assignment.createActive(parcelId, courierA, StrategyType.MANUAL, DISPATCHER));

        assertThatThrownBy(() -> assignmentRepository.saveAndFlush(
                Assignment.createActive(parcelId, courierB, StrategyType.MANUAL, DISPATCHER)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("Reassigning moves the active assignment to the new courier, with both couriers' load and the write-back to Parcel")
    void reassignMovesTheParcelToTheNewCourier() throws Exception {
        courier(courierA, 0);
        courier(courierB, 0);
        assignmentService.assignManual(parcelId, courierA, DISPATCHER);

        AssignmentResponse moved = assignmentService.reassign(parcelId, courierB, "Courier vehicle breakdown", DISPATCHER);

        assertThat(moved.courierId()).isEqualTo(courierB);
        assertThat(moved.status()).isEqualTo(AssignmentStatus.ACTIVE);
        List<Assignment> history = assignmentRepository.findByParcelIdOrderByAssignedAtDesc(parcelId);
        assertThat(history).extracting(Assignment::getStatus, Assignment::getCourierId)
                .containsExactlyInAnyOrder(tuple(AssignmentStatus.REASSIGNED, courierA), tuple(AssignmentStatus.ACTIVE, courierB));
        assertThat(assignmentRepository.findByParcelIdAndStatus(parcelId, AssignmentStatus.ACTIVE)).isPresent();
        assertThat(workload(courierA).getActiveDeliveries()).isZero();
        assertThat(workload(courierB).getActiveDeliveries()).isEqualTo(1);

        // Parcel was told twice, with the internal token: first courier A, then courier B
        List<String> patches = Infrastructure.PARCEL.requests().stream()
                .filter(request -> request.method().equals("PATCH")).map(request -> request.body()).toList();
        assertThat(patches).hasSize(2);
        assertThat(objectMapper.readTree(patches.get(0)).get("courierId").asText()).isEqualTo(courierA.toString());
        JsonNode second = objectMapper.readTree(patches.get(1));
        assertThat(second.get("courierId").asText()).isEqualTo(courierB.toString());
        assertThat(second.get("status").asText()).isEqualTo("ASSIGNED");
        assertThat(second.get("source").asText()).isEqualTo("DISPATCH");

        assertThat(outboxRepository.findAll()).extracting(OutboxEvent::getEventType)
                .containsExactlyInAnyOrder("parcel.assigned", "parcel.reassigned");
    }

    @Test
    @DisplayName("A parcel can be reassigned several times, also back to an earlier courier")
    void reassignRepeatedly() {
        courier(courierA, 0);
        courier(courierB, 0);
        assignmentService.assignManual(parcelId, courierA, DISPATCHER);

        assignmentService.reassign(parcelId, courierB, "First move", DISPATCHER);
        assignmentService.reassign(parcelId, courierA, "Back again", DISPATCHER);

        assertThat(assignmentRepository.findByParcelIdOrderByAssignedAtDesc(parcelId))
                .extracting(Assignment::getStatus)
                .containsExactlyInAnyOrder(AssignmentStatus.REASSIGNED, AssignmentStatus.REASSIGNED, AssignmentStatus.ACTIVE);
        assertThat(workload(courierA).getActiveDeliveries()).isEqualTo(1);
        assertThat(workload(courierB).getActiveDeliveries()).isZero();
    }

    @Test
    @DisplayName("The longest allowed reason (255 characters) still fits the assignment row")
    void longestReasonFits() {
        courier(courierA, 0);
        courier(courierB, 0);
        assignmentService.assignManual(parcelId, courierA, DISPATCHER);

        AssignmentResponse moved = assignmentService.reassign(parcelId, courierB, "r".repeat(255), DISPATCHER);

        assertThat(moved.reason()).hasSize(255);
    }

    @Test
    @DisplayName("When Parcel refuses the write-back the reassignment is rolled back completely")
    void parcelRefusalRollsTheReassignmentBack() {
        courier(courierA, 0);
        courier(courierB, 0);
        assignmentService.assignManual(parcelId, courierA, DISPATCHER);
        Infrastructure.PARCEL.respondWith(request -> Response.json(409, "{\"code\":\"INVALID_STATE\"}"));

        assertThatThrownBy(() -> assignmentService.reassign(parcelId, courierB, "Breakdown", DISPATCHER))
                .isInstanceOf(ConflictException.class);

        List<Assignment> history = assignmentRepository.findByParcelIdOrderByAssignedAtDesc(parcelId);
        assertThat(history).singleElement().satisfies(assignment -> {
            assertThat(assignment.getStatus()).isEqualTo(AssignmentStatus.ACTIVE);
            assertThat(assignment.getCourierId()).isEqualTo(courierA);
        });
        assertThat(workload(courierA).getActiveDeliveries()).isEqualTo(1);
        assertThat(workload(courierB).getActiveDeliveries()).isZero();
        assertThat(outboxRepository.findAll()).extracting(OutboxEvent::getEventType).containsExactly("parcel.assigned");
        assertThat(history.get(0).getAssignedAt()).isBefore(Instant.now());
    }
}
