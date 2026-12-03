package lk.swiftdrop.dispatch.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lk.swiftdrop.dispatch.client.ParcelClient;
import lk.swiftdrop.dispatch.common.BadRequestException;
import lk.swiftdrop.dispatch.common.ConflictException;
import lk.swiftdrop.dispatch.common.ErrorCode;
import lk.swiftdrop.dispatch.common.NotFoundException;
import lk.swiftdrop.dispatch.common.ServiceUnavailableException;
import lk.swiftdrop.dispatch.common.UnprocessableEntityException;
import lk.swiftdrop.dispatch.domain.Assignment;
import lk.swiftdrop.dispatch.domain.AssignmentStatus;
import lk.swiftdrop.dispatch.domain.CourierWorkload;
import lk.swiftdrop.dispatch.domain.OutboxEvent;
import lk.swiftdrop.dispatch.domain.StrategyType;
import lk.swiftdrop.dispatch.dto.AssignmentResponse;
import lk.swiftdrop.dispatch.dto.AutoAssignResponse;
import lk.swiftdrop.dispatch.dto.CourierWorkloadResponse;
import lk.swiftdrop.dispatch.dto.UnassignedParcel;
import lk.swiftdrop.dispatch.repository.AssignmentRepository;
import lk.swiftdrop.dispatch.repository.CourierWorkloadRepository;
import lk.swiftdrop.dispatch.repository.OutboxEventRepository;
import lk.swiftdrop.dispatch.strategy.AssignmentStrategy;
import lk.swiftdrop.dispatch.strategy.AssignmentStrategyFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AssignmentServiceTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private AssignmentRepository assignmentRepository;
    private CourierWorkloadRepository workloadRepository;
    private OutboxEventRepository outboxRepository;
    private AssignmentStrategyFactory strategyFactory;
    private ParcelClient parcelClient;
    private SseEmitterService sseEmitterService;
    private PlatformTransactionManager transactionManager;
    private AssignmentService assignmentService;

    private final UUID parcelId = UUID.randomUUID();
    private final UUID courierId = UUID.randomUUID();
    private final UUID dispatcherId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        assignmentRepository = mock(AssignmentRepository.class);
        workloadRepository = mock(CourierWorkloadRepository.class);
        outboxRepository = mock(OutboxEventRepository.class);
        strategyFactory = mock(AssignmentStrategyFactory.class);
        parcelClient = mock(ParcelClient.class);
        sseEmitterService = mock(SseEmitterService.class);
        transactionManager = mock(PlatformTransactionManager.class);
        when(transactionManager.getTransaction(any())).thenReturn(new SimpleTransactionStatus());

        assignmentService = new AssignmentService(
                assignmentRepository,
                workloadRepository,
                outboxRepository,
                strategyFactory,
                parcelClient,
                sseEmitterService,
                JSON,
                transactionManager
        );
    }

    @Test
    @DisplayName("Manual assignment saves the assignment, tells Parcel, increments courier load and writes the outbox event")
    void manualAssignSuccess() {
        CourierWorkload workload = new CourierWorkload(courierId, null, 2, 8, true, null);
        when(assignmentRepository.existsByParcelIdAndStatus(parcelId, AssignmentStatus.ACTIVE)).thenReturn(false);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(workload));
        when(workloadRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        AssignmentResponse response = assignmentService.assignManual(parcelId, courierId, dispatcherId);

        assertThat(response.parcelId()).isEqualTo(parcelId);
        assertThat(response.courierId()).isEqualTo(courierId);
        assertThat(response.status()).isEqualTo(AssignmentStatus.ACTIVE);
        assertThat(response.strategy()).isEqualTo(StrategyType.MANUAL);
        assertThat(workload.getActiveDeliveries()).isEqualTo(3);

        // The assignment is flushed (unique index check) before Parcel is told, and the event only follows a successful write-back
        InOrder inOrder = inOrder(assignmentRepository, parcelClient, outboxRepository);
        inOrder.verify(assignmentRepository).saveAndFlush(any(Assignment.class));
        inOrder.verify(parcelClient).assignCourier(parcelId, courierId);
        inOrder.verify(outboxRepository).save(any(OutboxEvent.class));
        verify(workloadRepository).save(workload);
        // the dispatch console listens for exactly these event names
        verify(sseEmitterService).broadcast(eq("assignment.created"), any(AssignmentResponse.class));
        verify(sseEmitterService).broadcast(eq("workload.changed"), any(CourierWorkloadResponse.class));
    }

    @Test
    @DisplayName("Manual assignment is rolled back when Parcel cannot be updated: no load, no event")
    void manualAssignFailsWhenParcelWriteBackFails() {
        CourierWorkload workload = new CourierWorkload(courierId, null, 2, 8, true, null);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(workload));
        doThrow(new ServiceUnavailableException("The Parcel service is not reachable"))
                .when(parcelClient).assignCourier(parcelId, courierId);

        assertThatThrownBy(() -> assignmentService.assignManual(parcelId, courierId, dispatcherId))
                .isInstanceOf(ServiceUnavailableException.class);

        assertThat(workload.getActiveDeliveries()).isEqualTo(2);
        verify(workloadRepository, never()).save(any());
        verify(outboxRepository, never()).save(any());
        verify(sseEmitterService, never()).broadcast(any(), any());
    }

    @Test
    @DisplayName("The assignment event is a complete envelope whose id is the outbox row id")
    void assignmentEventIsAnEnvelope() throws Exception {
        CourierWorkload workload = new CourierWorkload(courierId, null, 0, 8, true, null);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(workload));
        when(workloadRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        assignmentService.assignManual(parcelId, courierId, dispatcherId);

        ArgumentCaptor<OutboxEvent> captor = ArgumentCaptor.forClass(OutboxEvent.class);
        verify(outboxRepository).save(captor.capture());
        OutboxEvent event = captor.getValue();
        JsonNode envelope = JSON.readTree(event.getPayload());
        assertThat(envelope.isObject()).isTrue();
        assertThat(envelope.get("eventId").asText()).isEqualTo(event.getId().toString());
        assertThat(envelope.get("eventType").asText()).isEqualTo("parcel.assigned");
        assertThat(envelope.get("version").asInt()).isEqualTo(1);
        assertThat(envelope.get("producer").asText()).isEqualTo("dispatch-service");
        assertThat(envelope.get("aggregateId").asText()).isEqualTo(parcelId.toString());
        assertThat(envelope.get("correlationId").asText()).isNotBlank();
        assertThat(Instant.parse(envelope.get("occurredAt").asText())).isNotNull();
        JsonNode data = envelope.get("data");
        assertThat(data.get("parcelId").asText()).isEqualTo(parcelId.toString());
        assertThat(data.get("courierId").asText()).isEqualTo(courierId.toString());
        assertThat(data.get("strategy").asText()).isEqualTo("MANUAL");
        assertThat(data.get("assignedBy").asText()).isEqualTo(dispatcherId.toString());
        assertThat(envelope.get("payload")).isEqualTo(data);
        assertThat(event.getAggregateId()).isEqualTo(parcelId);
    }

    @Test
    @DisplayName("Manual assignment throws 409 Conflict when parcel is already assigned")
    void manualAssignConflictOnAlreadyAssigned() {
        when(assignmentRepository.existsByParcelIdAndStatus(parcelId, AssignmentStatus.ACTIVE)).thenReturn(true);

        assertThatThrownBy(() -> assignmentService.assignManual(parcelId, courierId, dispatcherId))
                .isInstanceOf(ConflictException.class)
                .hasMessageContaining("already assigned");
        verify(parcelClient, never()).assignCourier(any(), any());
    }

    @Test
    @DisplayName("Manual assignment throws 404 for a courier Dispatch has never heard of (there is no demo data)")
    void manualAssignFailsForUnknownCourier() {
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> assignmentService.assignManual(parcelId, courierId, dispatcherId))
                .isInstanceOf(NotFoundException.class)
                .hasMessageContaining("not found in workload registry");
        verify(parcelClient, never()).assignCourier(any(), any());
    }

    @Test
    @DisplayName("Manual assignment throws 422 when courier is unavailable")
    void manualAssignFailsWhenCourierOffline() {
        CourierWorkload offlineWorkload = new CourierWorkload(courierId, null, 0, 8, false, null);
        when(assignmentRepository.existsByParcelIdAndStatus(parcelId, AssignmentStatus.ACTIVE)).thenReturn(false);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(offlineWorkload));

        assertThatThrownBy(() -> assignmentService.assignManual(parcelId, courierId, dispatcherId))
                .isInstanceOf(UnprocessableEntityException.class)
                .hasMessageContaining("offline/unavailable");
        verify(parcelClient, never()).assignCourier(any(), any());
    }

    @Test
    @DisplayName("Manual assignment throws 422 when courier is at maximum capacity")
    void manualAssignFailsWhenCourierCapacityReached() {
        CourierWorkload fullWorkload = new CourierWorkload(courierId, null, 8, 8, true, null);
        when(assignmentRepository.existsByParcelIdAndStatus(parcelId, AssignmentStatus.ACTIVE)).thenReturn(false);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(fullWorkload));

        assertThatThrownBy(() -> assignmentService.assignManual(parcelId, courierId, dispatcherId))
                .isInstanceOf(UnprocessableEntityException.class)
                .hasMessageContaining("capacity");
        verify(parcelClient, never()).assignCourier(any(), any());
    }

    @Test
    @DisplayName("Reassignment decrements old courier, increments new courier, marks the old assignment REASSIGNED and tells Parcel")
    void reassignSuccess() {
        UUID oldCourierId = UUID.randomUUID();
        UUID newCourierId = UUID.randomUUID();
        Assignment currentAssignment = new Assignment(UUID.randomUUID(), parcelId, oldCourierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, dispatcherId, Instant.now().minusSeconds(100), null);

        CourierWorkload oldWorkload = new CourierWorkload(oldCourierId, null, 3, 8, true, null);
        CourierWorkload newWorkload = new CourierWorkload(newCourierId, null, 1, 8, true, null);

        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.of(currentAssignment));
        when(workloadRepository.findByIdForUpdate(newCourierId)).thenReturn(Optional.of(newWorkload));
        when(workloadRepository.findByIdForUpdate(oldCourierId)).thenReturn(Optional.of(oldWorkload));
        when(workloadRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        // Record what each flush writes, in order: the old row must be REASSIGNED before the new ACTIVE row goes in
        List<String> flushed = new ArrayList<>();
        when(assignmentRepository.saveAndFlush(any(Assignment.class))).thenAnswer(invocation -> {
            Assignment assignment = invocation.getArgument(0);
            flushed.add(assignment.getStatus() + ":" + assignment.getCourierId());
            return assignment;
        });

        AssignmentResponse response = assignmentService.reassign(parcelId, newCourierId, "Courier vehicle breakdown", dispatcherId);

        assertThat(response.parcelId()).isEqualTo(parcelId);
        assertThat(response.courierId()).isEqualTo(newCourierId);
        assertThat(response.status()).isEqualTo(AssignmentStatus.ACTIVE);

        assertThat(flushed).containsExactly("REASSIGNED:" + oldCourierId, "ACTIVE:" + newCourierId);
        assertThat(currentAssignment.getStatus()).isEqualTo(AssignmentStatus.REASSIGNED);
        assertThat(currentAssignment.getReason()).isEqualTo("Courier vehicle breakdown");
        assertThat(oldWorkload.getActiveDeliveries()).isEqualTo(2);
        assertThat(newWorkload.getActiveDeliveries()).isEqualTo(2);

        InOrder inOrder = inOrder(assignmentRepository, parcelClient, outboxRepository);
        inOrder.verify(assignmentRepository, org.mockito.Mockito.times(2)).saveAndFlush(any(Assignment.class));
        inOrder.verify(parcelClient).assignCourier(parcelId, newCourierId);
        inOrder.verify(outboxRepository).save(any(OutboxEvent.class));

        ArgumentCaptor<OutboxEvent> outboxCaptor = ArgumentCaptor.forClass(OutboxEvent.class);
        verify(outboxRepository).save(outboxCaptor.capture());
        assertThat(outboxCaptor.getValue().getEventType()).isEqualTo("parcel.reassigned");

        // the dispatch console listens for exactly these event names (one workload update per courier)
        verify(sseEmitterService).broadcast(eq("assignment.reassigned"), any(AssignmentResponse.class));
        verify(sseEmitterService, org.mockito.Mockito.times(2)).broadcast(eq("workload.changed"), any(CourierWorkloadResponse.class));
    }

    @Test
    @DisplayName("The reason of the new assignment never exceeds the 255 characters of the column")
    void reassignKeepsTheStoredReasonWithinTheColumn() {
        UUID oldCourierId = UUID.randomUUID();
        UUID newCourierId = UUID.randomUUID();
        Assignment current = new Assignment(UUID.randomUUID(), parcelId, oldCourierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, dispatcherId, Instant.now(), null);
        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.of(current));
        when(workloadRepository.findByIdForUpdate(newCourierId))
                .thenReturn(Optional.of(new CourierWorkload(newCourierId, null, 0, 8, true, null)));
        when(workloadRepository.findByIdForUpdate(oldCourierId)).thenReturn(Optional.empty());
        when(workloadRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        String longReason = "r".repeat(255);
        AssignmentResponse response = assignmentService.reassign(parcelId, newCourierId, longReason, dispatcherId);

        assertThat(response.reason()).hasSize(255).startsWith("Reassigned from " + oldCourierId);
        assertThat(current.getReason()).isEqualTo(longReason);
    }

    @Test
    @DisplayName("Reassignment is rolled back when Parcel cannot be updated: no load change, no event")
    void reassignFailsWhenParcelWriteBackFails() {
        UUID oldCourierId = UUID.randomUUID();
        UUID newCourierId = UUID.randomUUID();
        Assignment current = new Assignment(UUID.randomUUID(), parcelId, oldCourierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, dispatcherId, Instant.now(), null);
        CourierWorkload newWorkload = new CourierWorkload(newCourierId, null, 1, 8, true, null);
        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.of(current));
        when(workloadRepository.findByIdForUpdate(newCourierId)).thenReturn(Optional.of(newWorkload));
        when(workloadRepository.findByIdForUpdate(oldCourierId)).thenReturn(Optional.empty());
        doThrow(new ConflictException(ErrorCode.INVALID_STATE, "not waiting"))
                .when(parcelClient).assignCourier(parcelId, newCourierId);

        assertThatThrownBy(() -> assignmentService.reassign(parcelId, newCourierId, "Breakdown", dispatcherId))
                .isInstanceOf(ConflictException.class);

        assertThat(newWorkload.getActiveDeliveries()).isEqualTo(1);
        verify(outboxRepository, never()).save(any());
    }

    @Test
    @DisplayName("Reassignment throws BadRequestException when reason is empty")
    void reassignFailsWithoutReason() {
        assertThatThrownBy(() -> assignmentService.reassign(parcelId, courierId, "  ", dispatcherId))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("mandatory");
    }

    @Test
    @DisplayName("Reassignment throws NotFoundException when the parcel has no active assignment")
    void reassignFailsWithoutActiveAssignment() {
        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.empty());

        assertThatThrownBy(() -> assignmentService.reassign(parcelId, courierId, "Breakdown", dispatcherId))
                .isInstanceOf(NotFoundException.class)
                .hasMessageContaining("No active assignment");
    }

    @Test
    @DisplayName("Reassignment throws ConflictException when new courier is same as old courier")
    void reassignFailsForSameCourier() {
        Assignment currentAssignment = new Assignment(UUID.randomUUID(), parcelId, courierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, dispatcherId, Instant.now(), null);
        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.of(currentAssignment));

        assertThatThrownBy(() -> assignmentService.reassign(parcelId, courierId, "Breakdown", dispatcherId))
                .isInstanceOf(ConflictException.class)
                .hasMessageContaining("cannot be the same");
    }

    @Test
    @DisplayName("Reassignment checks that the target courier exists, is available and has capacity")
    void reassignChecksTheTargetCourier() {
        UUID newCourierId = UUID.randomUUID();
        Assignment current = new Assignment(UUID.randomUUID(), parcelId, courierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, dispatcherId, Instant.now(), null);
        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.of(current));

        when(workloadRepository.findByIdForUpdate(newCourierId)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> assignmentService.reassign(parcelId, newCourierId, "Breakdown", dispatcherId))
                .isInstanceOf(NotFoundException.class).hasMessageContaining("Target courier");

        when(workloadRepository.findByIdForUpdate(newCourierId))
                .thenReturn(Optional.of(new CourierWorkload(newCourierId, null, 0, 8, false, null)));
        assertThatThrownBy(() -> assignmentService.reassign(parcelId, newCourierId, "Breakdown", dispatcherId))
                .isInstanceOf(UnprocessableEntityException.class).hasMessageContaining("unavailable");

        when(workloadRepository.findByIdForUpdate(newCourierId))
                .thenReturn(Optional.of(new CourierWorkload(newCourierId, null, 8, 8, true, null)));
        assertThatThrownBy(() -> assignmentService.reassign(parcelId, newCourierId, "Breakdown", dispatcherId))
                .isInstanceOf(UnprocessableEntityException.class).hasMessageContaining("capacity");

        verify(parcelClient, never()).assignCourier(any(), any());
    }

    @Test
    @DisplayName("Auto-assign with several parcels (oldest first) assigns eligible ones, writes each back to Parcel and reports the rest")
    void autoAssignBatch() {
        UUID p1 = UUID.randomUUID();
        UUID p2 = UUID.randomUUID();
        UUID p3 = UUID.randomUUID();
        UUID unknown = UUID.randomUUID();
        UnassignedParcel parcel1 = new UnassignedParcel(p1, "SWD-1", null, "Colombo", "SMALL", 1.0, Instant.now().minusSeconds(500));
        UnassignedParcel parcel2 = new UnassignedParcel(p2, "SWD-2", null, "Kandy", "MEDIUM", 2.0, Instant.now().minusSeconds(100));
        UnassignedParcel parcel3 = new UnassignedParcel(p3, "SWD-3", null, "Galle", "LARGE", 3.0, Instant.now().minusSeconds(900));

        // Parcel's queue is the one source for the parcel data; it is not in creation order
        when(parcelClient.getAwaitingParcels()).thenReturn(List.of(parcel1, parcel2, parcel3));

        AssignmentStrategy strategy = mock(AssignmentStrategy.class);
        when(strategyFactory.getStrategy(StrategyType.LEAST_LOADED)).thenReturn(strategy);

        CourierWorkload courier = new CourierWorkload(courierId, null, 1, 8, true, null);
        when(workloadRepository.findByAvailableTrue()).thenReturn(List.of(courier));
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(courier));
        when(workloadRepository.save(any())).thenReturn(courier);

        // Parcel 3 (oldest) and parcel 1 get a courier, parcel 2 gets no eligible courier
        when(strategy.selectCourier(parcel3, List.of(courier))).thenReturn(Optional.of(courier));
        when(strategy.selectCourier(parcel1, List.of(courier))).thenReturn(Optional.of(courier));
        when(strategy.selectCourier(parcel2, List.of(courier))).thenReturn(Optional.empty());

        AutoAssignResponse response = assignmentService.autoAssign(List.of(p1, p2, p3, p2, unknown),
                StrategyType.LEAST_LOADED, dispatcherId);

        assertThat(response.assigned()).extracting(AutoAssignResponse.AssignedItem::parcelId).containsExactly(p3, p1);
        assertThat(response.skipped()).extracting(AutoAssignResponse.SkippedItem::parcelId)
                .containsExactlyInAnyOrder(p2, unknown);
        assertThat(response.skipped()).filteredOn(item -> item.parcelId().equals(unknown))
                .singleElement().satisfies(item -> assertThat(item.reason()).contains("not waiting for a courier"));

        InOrder inOrder = inOrder(parcelClient);
        inOrder.verify(parcelClient).assignCourier(p3, courierId);
        inOrder.verify(parcelClient).assignCourier(p1, courierId);
        verify(parcelClient, never()).assignCourier(eq(p2), any());
        verify(outboxRepository, org.mockito.Mockito.times(2)).save(any(OutboxEvent.class));
        verify(sseEmitterService, org.mockito.Mockito.times(2)).broadcast(eq("assignment.created"), any(AssignmentResponse.class));
        verify(sseEmitterService, org.mockito.Mockito.times(2)).broadcast(eq("workload.changed"), any(CourierWorkloadResponse.class));
    }

    @Test
    @DisplayName("Auto-assign with an empty request does nothing")
    void autoAssignWithoutParcels() {
        AutoAssignResponse response = assignmentService.autoAssign(List.of(), StrategyType.LEAST_LOADED, dispatcherId);

        assertThat(response.assigned()).isEmpty();
        assertThat(response.skipped()).isEmpty();
        verify(parcelClient, never()).getAwaitingParcels();
    }

    @Test
    @DisplayName("Auto-assign fails with the Parcel error when the queue cannot be read (no demo parcels)")
    void autoAssignFailsWhenParcelIsDown() {
        when(strategyFactory.getStrategy(StrategyType.LEAST_LOADED)).thenReturn(mock(AssignmentStrategy.class));
        when(parcelClient.getAwaitingParcels()).thenThrow(new ServiceUnavailableException("The Parcel service is not reachable"));

        assertThatThrownBy(() -> assignmentService.autoAssign(List.of(parcelId), StrategyType.LEAST_LOADED, dispatcherId))
                .isInstanceOf(ServiceUnavailableException.class);
    }

    @Test
    @DisplayName("Auto-assign stops calling Parcel after it fails, reports the remaining parcels and keeps nothing for the failed one")
    void autoAssignStopsWhenParcelWriteBackFails() {
        UUID p1 = UUID.randomUUID();
        UUID p2 = UUID.randomUUID();
        UnassignedParcel parcel1 = new UnassignedParcel(p1, "SWD-1", null, "Colombo", "SMALL", 1.0, Instant.now().minusSeconds(500));
        UnassignedParcel parcel2 = new UnassignedParcel(p2, "SWD-2", null, "Kandy", "SMALL", 1.0, Instant.now().minusSeconds(100));
        when(parcelClient.getAwaitingParcels()).thenReturn(List.of(parcel1, parcel2));
        AssignmentStrategy strategy = mock(AssignmentStrategy.class);
        when(strategyFactory.getStrategy(StrategyType.LEAST_LOADED)).thenReturn(strategy);
        CourierWorkload courier = new CourierWorkload(courierId, null, 0, 8, true, null);
        when(workloadRepository.findByAvailableTrue()).thenReturn(List.of(courier));
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(courier));
        when(strategy.selectCourier(any(), any())).thenReturn(Optional.of(courier));
        doThrow(new ServiceUnavailableException("The Parcel service is not reachable"))
                .when(parcelClient).assignCourier(p1, courierId);

        AutoAssignResponse response = assignmentService.autoAssign(List.of(p1, p2), StrategyType.LEAST_LOADED, dispatcherId);

        assertThat(response.assigned()).isEmpty();
        assertThat(response.skipped()).extracting(AutoAssignResponse.SkippedItem::parcelId).containsExactly(p1, p2);
        verify(parcelClient).assignCourier(p1, courierId);
        verify(parcelClient, never()).assignCourier(eq(p2), any());
        assertThat(courier.getActiveDeliveries()).isZero();
        verify(outboxRepository, never()).save(any());
    }

    @Test
    @DisplayName("Auto-assign reports a Parcel rejection for one parcel and carries on with the next")
    void autoAssignContinuesAfterAParcelRejection() {
        UUID p1 = UUID.randomUUID();
        UUID p2 = UUID.randomUUID();
        UnassignedParcel parcel1 = new UnassignedParcel(p1, "SWD-1", null, "Colombo", "SMALL", 1.0, Instant.now().minusSeconds(500));
        UnassignedParcel parcel2 = new UnassignedParcel(p2, "SWD-2", null, "Kandy", "SMALL", 1.0, Instant.now().minusSeconds(100));
        when(parcelClient.getAwaitingParcels()).thenReturn(List.of(parcel1, parcel2));
        AssignmentStrategy strategy = mock(AssignmentStrategy.class);
        when(strategyFactory.getStrategy(StrategyType.LEAST_LOADED)).thenReturn(strategy);
        CourierWorkload courier = new CourierWorkload(courierId, null, 0, 8, true, null);
        when(workloadRepository.findByAvailableTrue()).thenReturn(List.of(courier));
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(courier));
        when(workloadRepository.save(any())).thenReturn(courier);
        when(strategy.selectCourier(any(), any())).thenReturn(Optional.of(courier));
        doThrow(new ConflictException(ErrorCode.INVALID_STATE, "Parcel is not waiting for a courier"))
                .when(parcelClient).assignCourier(p1, courierId);

        AutoAssignResponse response = assignmentService.autoAssign(List.of(p1, p2), StrategyType.LEAST_LOADED, dispatcherId);

        assertThat(response.assigned()).extracting(AutoAssignResponse.AssignedItem::parcelId).containsExactly(p2);
        assertThat(response.skipped()).singleElement().satisfies(item -> {
            assertThat(item.parcelId()).isEqualTo(p1);
            assertThat(item.reason()).contains("not waiting");
        });
    }

    @Test
    @DisplayName("Auto-assign skips parcels that already have an assignment, a lost race and unexpected errors without leaking details")
    void autoAssignSkipsConflictsAndErrors() {
        UUID assignedAlready = UUID.randomUUID();
        UUID raced = UUID.randomUUID();
        UUID broken = UUID.randomUUID();
        UUID chosenCourierGone = UUID.randomUUID();
        Instant base = Instant.now().minusSeconds(1000);
        UnassignedParcel p1 = new UnassignedParcel(assignedAlready, "SWD-1", null, "A", "SMALL", 1.0, base);
        UnassignedParcel p2 = new UnassignedParcel(raced, "SWD-2", null, "A", "SMALL", 1.0, base.plusSeconds(1));
        UnassignedParcel p3 = new UnassignedParcel(broken, "SWD-3", null, "A", "SMALL", 1.0, base.plusSeconds(2));
        UnassignedParcel p4 = new UnassignedParcel(chosenCourierGone, "SWD-4", null, "A", "SMALL", 1.0, base.plusSeconds(3));
        when(parcelClient.getAwaitingParcels()).thenReturn(List.of(p1, p2, p3, p4));
        AssignmentStrategy strategy = mock(AssignmentStrategy.class);
        when(strategyFactory.getStrategy(StrategyType.ZONE_BASED)).thenReturn(strategy);
        CourierWorkload courier = new CourierWorkload(courierId, null, 0, 8, true, null);
        when(workloadRepository.findByAvailableTrue()).thenReturn(List.of(courier));
        when(strategy.selectCourier(any(), any())).thenReturn(Optional.of(courier));
        when(assignmentRepository.existsByParcelIdAndStatus(assignedAlready, AssignmentStatus.ACTIVE)).thenReturn(true);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(courier))
                .thenReturn(Optional.of(courier)).thenReturn(Optional.empty());
        when(assignmentRepository.saveAndFlush(any(Assignment.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate key value violates unique constraint ux_assignment_active_parcel"))
                .thenThrow(new IllegalStateException("jdbc:postgresql://secret-host"));

        AutoAssignResponse response = assignmentService.autoAssign(
                List.of(assignedAlready, raced, broken, chosenCourierGone), StrategyType.ZONE_BASED, dispatcherId);

        assertThat(response.assigned()).isEmpty();
        assertThat(response.skipped()).extracting(AutoAssignResponse.SkippedItem::parcelId)
                .containsExactly(assignedAlready, raced, broken, chosenCourierGone);
        assertThat(response.skipped()).extracting(AutoAssignResponse.SkippedItem::reason).containsExactly(
                "Parcel already assigned",
                "Parcel already assigned",
                "Unexpected error while assigning the parcel",
                "Courier capacity changed concurrently, skipped");
        verify(parcelClient, never()).assignCourier(any(), any());
    }

    @Test
    @DisplayName("Closing an assignment releases the courier's capacity and marks it COMPLETED")
    void closeActiveAssignmentCompletesAndReleasesCapacity() {
        Assignment active = new Assignment(UUID.randomUUID(), parcelId, courierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, dispatcherId, Instant.now(), null);
        CourierWorkload workload = new CourierWorkload(courierId, null, 3, 8, true, null);
        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.of(active));
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(workload));
        when(workloadRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        boolean closed = assignmentService.closeActiveAssignment(parcelId, AssignmentStatus.COMPLETED, "Parcel delivered");

        assertThat(closed).isTrue();
        assertThat(active.getStatus()).isEqualTo(AssignmentStatus.COMPLETED);
        assertThat(active.getReason()).isEqualTo("Parcel delivered");
        assertThat(workload.getActiveDeliveries()).isEqualTo(2);
        verify(assignmentRepository).save(active);
        verify(sseEmitterService).broadcast(eq("workload.changed"), any());
    }

    @Test
    @DisplayName("Closing an assignment as CANCELLED works without a known courier row")
    void closeActiveAssignmentCancelled() {
        Assignment active = new Assignment(UUID.randomUUID(), parcelId, courierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, dispatcherId, Instant.now(), null);
        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.of(active));
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.empty());

        assertThat(assignmentService.closeActiveAssignment(parcelId, AssignmentStatus.CANCELLED, "Parcel cancelled")).isTrue();

        assertThat(active.getStatus()).isEqualTo(AssignmentStatus.CANCELLED);
        verify(workloadRepository, never()).save(any());
    }

    @Test
    @DisplayName("Closing is idempotent: a parcel without an active assignment is left alone")
    void closeActiveAssignmentTwiceDoesNothing() {
        when(assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE))
                .thenReturn(Optional.empty());

        assertThat(assignmentService.closeActiveAssignment(parcelId, AssignmentStatus.COMPLETED, "Parcel delivered")).isFalse();

        verify(workloadRepository, never()).findByIdForUpdate(any());
        verify(assignmentRepository, never()).save(any());
    }

    @Test
    @DisplayName("An assignment can only be closed as COMPLETED or CANCELLED")
    void closeActiveAssignmentRejectsOtherOutcomes() {
        assertThatThrownBy(() -> assignmentService.closeActiveAssignment(parcelId, AssignmentStatus.REASSIGNED, "x"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> assignmentService.closeActiveAssignment(parcelId, AssignmentStatus.ACTIVE, "x"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("The workload board only shows couriers that were reported to Dispatch: nothing is seeded")
    void courierWorkloadsAreNeverSeeded() {
        when(workloadRepository.findAll()).thenReturn(List.of());

        assertThat(assignmentService.getCourierWorkloads()).isEmpty();

        verify(workloadRepository, never()).save(any());

        when(workloadRepository.findAll()).thenReturn(List.of(new CourierWorkload(courierId, null, 1, 8, true, null)));
        assertThat(assignmentService.getCourierWorkloads()).singleElement()
                .satisfies(workload -> assertThat(workload.courierId()).isEqualTo(courierId));
    }

    @Test
    @DisplayName("The queue hides parcels that already have an active assignment")
    void unassignedQueueHidesAssignedParcels() {
        UUID other = UUID.randomUUID();
        UnassignedParcel waiting = new UnassignedParcel(parcelId, "SWD-1", null, "A", "SMALL", 1.0, Instant.now());
        UnassignedParcel taken = new UnassignedParcel(other, "SWD-2", null, "A", "SMALL", 1.0, Instant.now());
        when(parcelClient.getUnassignedParcels(null, null, 0, 50)).thenReturn(List.of(waiting, taken));
        when(assignmentRepository.existsByParcelIdAndStatus(other, AssignmentStatus.ACTIVE)).thenReturn(true);

        assertThat(assignmentService.getUnassignedParcels(null, null, 0, 50)).containsExactly(waiting);
    }

    @Test
    @DisplayName("Assignment history can be filtered by parcel and/or courier")
    void assignmentHistory() {
        Assignment older = new Assignment(UUID.randomUUID(), parcelId, courierId, StrategyType.MANUAL,
                AssignmentStatus.REASSIGNED, dispatcherId, Instant.now().minusSeconds(60), null);
        Assignment newer = new Assignment(UUID.randomUUID(), parcelId, courierId, StrategyType.MANUAL,
                AssignmentStatus.ACTIVE, dispatcherId, Instant.now(), null);
        when(assignmentRepository.findByParcelIdAndCourierIdOrderByAssignedAtDesc(parcelId, courierId)).thenReturn(List.of(newer, older));
        when(assignmentRepository.findByParcelIdOrderByAssignedAtDesc(parcelId)).thenReturn(List.of(newer));
        when(assignmentRepository.findByCourierIdOrderByAssignedAtDesc(courierId)).thenReturn(List.of(older));
        when(assignmentRepository.findAll()).thenReturn(List.of(older, newer));

        assertThat(assignmentService.getAssignments(parcelId, courierId)).hasSize(2);
        assertThat(assignmentService.getAssignments(parcelId, null)).extracting(AssignmentResponse::status)
                .containsExactly(AssignmentStatus.ACTIVE);
        assertThat(assignmentService.getAssignments(null, courierId)).extracting(AssignmentResponse::status)
                .containsExactly(AssignmentStatus.REASSIGNED);
        assertThat(assignmentService.getAssignments(null, null)).extracting(AssignmentResponse::status)
                .containsExactly(AssignmentStatus.ACTIVE, AssignmentStatus.REASSIGNED);
    }

    @Test
    @DisplayName("Admin capacity override successfully updates maxActive and broadcasts event")
    void updateCourierCapacitySuccess() {
        CourierWorkload courier = new CourierWorkload(courierId, null, 2, 8, true, null);
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.of(courier));
        when(workloadRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        var response = assignmentService.updateCourierCapacity(courierId, 15);

        assertThat(response.maxActive()).isEqualTo(15);
        assertThat(courier.getMaxActive()).isEqualTo(15);
        verify(workloadRepository).save(courier);
        verify(sseEmitterService).broadcast(eq("workload.changed"), any());
    }

    @Test
    @DisplayName("Capacity override with non-positive value fails")
    void updateCourierCapacityNonPositiveFails() {
        assertThatThrownBy(() -> assignmentService.updateCourierCapacity(courierId, 0))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    @DisplayName("Capacity override for an unknown courier is a 404")
    void updateCourierCapacityUnknownCourier() {
        when(workloadRepository.findByIdForUpdate(courierId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> assignmentService.updateCourierCapacity(courierId, 5))
                .isInstanceOf(NotFoundException.class);
    }
}
