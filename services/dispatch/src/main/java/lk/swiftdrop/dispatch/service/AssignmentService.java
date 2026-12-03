package lk.swiftdrop.dispatch.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import lk.swiftdrop.dispatch.client.ParcelClient;
import lk.swiftdrop.dispatch.common.ApiException;
import lk.swiftdrop.dispatch.common.BadGatewayException;
import lk.swiftdrop.dispatch.common.BadRequestException;
import lk.swiftdrop.dispatch.common.ConflictException;
import lk.swiftdrop.dispatch.common.CorrelationIdFilter;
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
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class AssignmentService {

    private static final Logger log = LoggerFactory.getLogger(AssignmentService.class);

    /** Length of the {@code assignment.reason} column. */
    private static final int REASON_MAX_LENGTH = 255;

    private final AssignmentRepository assignmentRepository;
    private final CourierWorkloadRepository workloadRepository;
    private final OutboxEventRepository outboxRepository;
    private final AssignmentStrategyFactory strategyFactory;
    private final ParcelClient parcelClient;
    private final SseEmitterService sseEmitterService;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate transactionTemplate;

    public AssignmentService(AssignmentRepository assignmentRepository,
                             CourierWorkloadRepository workloadRepository,
                             OutboxEventRepository outboxRepository,
                             AssignmentStrategyFactory strategyFactory,
                             ParcelClient parcelClient,
                             SseEmitterService sseEmitterService,
                             ObjectMapper objectMapper,
                             PlatformTransactionManager transactionManager) {
        this.assignmentRepository = assignmentRepository;
        this.workloadRepository = workloadRepository;
        this.outboxRepository = outboxRepository;
        this.strategyFactory = strategyFactory;
        this.parcelClient = parcelClient;
        this.sseEmitterService = sseEmitterService;
        this.objectMapper = objectMapper;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
    }

    @Transactional
    public AssignmentResponse assignManual(UUID parcelId, UUID courierId, UUID assignedBy) {
        // 1. Guard against double-assignment
        if (assignmentRepository.existsByParcelIdAndStatus(parcelId, AssignmentStatus.ACTIVE)) {
            throw new ConflictException(ErrorCode.PARCEL_ALREADY_ASSIGNED,
                    "Parcel " + parcelId + " is already assigned to a courier");
        }

        // 2. Lock courier with SELECT ... FOR UPDATE
        CourierWorkload workload = workloadRepository.findByIdForUpdate(courierId)
                .orElseThrow(() -> new NotFoundException("Courier " + courierId + " not found in workload registry"));

        // 3. Check capacity and availability
        if (!workload.isAvailable()) {
            throw new UnprocessableEntityException(ErrorCode.COURIER_UNAVAILABLE,
                    "Courier " + courierId + " is currently offline/unavailable");
        }
        if (workload.getActiveDeliveries() >= workload.getMaxActive()) {
            throw new UnprocessableEntityException(ErrorCode.COURIER_CAPACITY_EXCEEDED,
                    "Courier " + courierId + " has reached maximum active delivery capacity (" + workload.getMaxActive() + ")");
        }

        // 4. Create active assignment. It is flushed first, so that the unique index on active assignments rejects a
        //    concurrent double assignment before the Parcel service is told about it.
        Instant now = Instant.now();
        Assignment assignment = new Assignment(UUID.randomUUID(), parcelId, courierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, assignedBy, now, null);
        assignmentRepository.saveAndFlush(assignment);

        // 5. Write the assignment back to Parcel; a failure here rolls everything above back
        parcelClient.assignCourier(parcelId, courierId);

        // 6. Update courier workload
        workload.incrementActive(now);
        CourierWorkload savedWorkload = workloadRepository.save(workload);

        // 7. Record outbox event for reliable publishing
        recordEvent("parcel.assigned", parcelId, Map.of(
                "parcelId", parcelId.toString(),
                "courierId", courierId.toString(),
                "strategy", "MANUAL",
                "assignedBy", assignedBy.toString()
        ));

        // 8. Broadcast to the open consoles
        sseEmitterService.broadcast("assignment.created", AssignmentResponse.from(assignment));
        sseEmitterService.broadcast("workload.changed", CourierWorkloadResponse.from(savedWorkload));

        log.info("Manually assigned parcel {} to courier {} by {}", parcelId, courierId, assignedBy);
        return AssignmentResponse.from(assignment);
    }

    public AutoAssignResponse autoAssign(List<UUID> parcelIds, StrategyType strategyType, UUID assignedBy) {
        if (parcelIds == null || parcelIds.isEmpty()) {
            return new AutoAssignResponse(List.of(), List.of());
        }

        AssignmentStrategy strategy = strategyFactory.getStrategy(strategyType);

        // The queue of Parcel carries everything the strategies need (zone, creation time); fetch it once
        Map<UUID, UnassignedParcel> waiting = parcelClient.getAwaitingParcels().stream()
                .filter(p -> p.parcelId() != null)
                .collect(Collectors.toMap(UnassignedParcel::parcelId, Function.identity(), (first, second) -> first));

        List<AutoAssignResponse.AssignedItem> assigned = new ArrayList<>();
        List<AutoAssignResponse.SkippedItem> skipped = new ArrayList<>();

        // Oldest parcels first
        List<UnassignedParcel> parcels = new ArrayList<>();
        for (UUID parcelId : new LinkedHashSet<>(parcelIds)) {
            UnassignedParcel parcel = waiting.get(parcelId);
            if (parcel == null) {
                skipped.add(new AutoAssignResponse.SkippedItem(parcelId,
                        "Parcel is not waiting for a courier (not found, or not in CREATED or RESCHEDULED status)"));
            } else {
                parcels.add(parcel);
            }
        }
        parcels.sort(Comparator.comparing(UnassignedParcel::createdAt, Comparator.nullsLast(Comparator.naturalOrder())));

        boolean parcelServiceFailing = false;
        for (UnassignedParcel parcel : parcels) {
            if (parcelServiceFailing) {
                skipped.add(new AutoAssignResponse.SkippedItem(parcel.parcelId(),
                        "Skipped: the Parcel service is not answering"));
                continue;
            }
            try {
                // Each parcel gets its own transaction, so one failure does not roll back the others
                Optional<AutoAssignResponse.AssignedItem> item = transactionTemplate.execute(
                        status -> assignOne(parcel, strategy, strategyType, assignedBy, skipped));
                item.ifPresent(assigned::add);
            } catch (ServiceUnavailableException | BadGatewayException ex) {
                log.warn("Auto-assign of parcel {} failed, the remaining parcels are skipped: {}",
                        parcel.parcelId(), ex.getMessage());
                skipped.add(new AutoAssignResponse.SkippedItem(parcel.parcelId(), ex.getMessage()));
                parcelServiceFailing = true;
            } catch (ApiException ex) {
                log.warn("Auto-assign failed for parcel {}: {}", parcel.parcelId(), ex.getMessage());
                skipped.add(new AutoAssignResponse.SkippedItem(parcel.parcelId(), ex.getMessage()));
            } catch (DataIntegrityViolationException ex) {
                log.warn("Auto-assign found parcel {} already assigned: {}", parcel.parcelId(), ex.getMessage());
                skipped.add(new AutoAssignResponse.SkippedItem(parcel.parcelId(), "Parcel already assigned"));
            } catch (RuntimeException ex) {
                log.error("Auto-assign failed for parcel {}", parcel.parcelId(), ex);
                skipped.add(new AutoAssignResponse.SkippedItem(parcel.parcelId(),
                        "Unexpected error while assigning the parcel"));
            }
        }

        return new AutoAssignResponse(assigned, skipped);
    }

    /** Runs inside the transaction of one parcel; an exception rolls it back. */
    private Optional<AutoAssignResponse.AssignedItem> assignOne(UnassignedParcel parcel, AssignmentStrategy strategy,
                                                                 StrategyType strategyType, UUID assignedBy,
                                                                 List<AutoAssignResponse.SkippedItem> skipped) {
        UUID parcelId = parcel.parcelId();

        // Check if already assigned
        if (assignmentRepository.existsByParcelIdAndStatus(parcelId, AssignmentStatus.ACTIVE)) {
            skipped.add(new AutoAssignResponse.SkippedItem(parcelId, "Parcel already assigned"));
            return Optional.empty();
        }

        // Retrieve available couriers
        List<CourierWorkload> couriers = workloadRepository.findByAvailableTrue();
        Optional<CourierWorkload> chosen = strategy.selectCourier(parcel, couriers);
        if (chosen.isEmpty()) {
            skipped.add(new AutoAssignResponse.SkippedItem(parcelId,
                    "No eligible courier found under " + strategyType + " strategy"));
            return Optional.empty();
        }

        // Lock chosen courier
        UUID chosenCourierId = chosen.get().getCourierId();
        CourierWorkload lockedWorkload = workloadRepository.findByIdForUpdate(chosenCourierId).orElse(null);
        if (lockedWorkload == null || !lockedWorkload.isEligible()) {
            skipped.add(new AutoAssignResponse.SkippedItem(parcelId, "Courier capacity changed concurrently, skipped"));
            return Optional.empty();
        }

        // Save assignment (flushed before Parcel is called), write it back to Parcel and increment load
        Instant now = Instant.now();
        Assignment assignment = new Assignment(UUID.randomUUID(), parcelId, chosenCourierId,
                strategyType, AssignmentStatus.ACTIVE, assignedBy, now, null);
        assignmentRepository.saveAndFlush(assignment);
        parcelClient.assignCourier(parcelId, chosenCourierId);

        lockedWorkload.incrementActive(now);
        CourierWorkload savedWorkload = workloadRepository.save(lockedWorkload);

        recordEvent("parcel.assigned", parcelId, Map.of(
                "parcelId", parcelId.toString(),
                "courierId", chosenCourierId.toString(),
                "strategy", strategyType.name(),
                "assignedBy", assignedBy.toString()
        ));

        sseEmitterService.broadcast("assignment.created", AssignmentResponse.from(assignment));
        sseEmitterService.broadcast("workload.changed", CourierWorkloadResponse.from(savedWorkload));

        return Optional.of(new AutoAssignResponse.AssignedItem(parcelId, chosenCourierId, strategyType.name()));
    }

    @Transactional
    public AssignmentResponse reassign(UUID parcelId, UUID newCourierId, String reason, UUID assignedBy) {
        if (reason == null || reason.trim().isEmpty()) {
            throw new BadRequestException("Reason for reassignment is mandatory");
        }

        // 1. Locate (and lock) the current active assignment
        Assignment active = assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE)
                .orElseThrow(() -> new NotFoundException("No active assignment found for parcel " + parcelId));

        UUID oldCourierId = active.getCourierId();
        if (oldCourierId.equals(newCourierId)) {
            throw new ConflictException(ErrorCode.INVALID_STATE, "New courier cannot be the same as the current assigned courier");
        }

        // 2. Lock new courier and verify capacity
        CourierWorkload newCourierWorkload = workloadRepository.findByIdForUpdate(newCourierId)
                .orElseThrow(() -> new NotFoundException("Target courier " + newCourierId + " not found"));

        if (!newCourierWorkload.isAvailable()) {
            throw new UnprocessableEntityException(ErrorCode.COURIER_UNAVAILABLE, "Target courier is unavailable");
        }
        if (newCourierWorkload.getActiveDeliveries() >= newCourierWorkload.getMaxActive()) {
            throw new UnprocessableEntityException(ErrorCode.COURIER_CAPACITY_EXCEEDED,
                    "Target courier capacity exceeded (max " + newCourierWorkload.getMaxActive() + ")");
        }

        // 3. Lock old courier and decrement active deliveries
        CourierWorkload oldCourierWorkload = workloadRepository.findByIdForUpdate(oldCourierId).orElse(null);
        if (oldCourierWorkload != null) {
            oldCourierWorkload.decrementActive();
            workloadRepository.save(oldCourierWorkload);
        }

        // 4. Mark old assignment as REASSIGNED. Hibernate runs inserts before updates, so this has to be flushed before
        //    the new ACTIVE row is inserted, or the unique index on active assignments rejects the insert.
        active.reassign(reason);
        assignmentRepository.saveAndFlush(active);

        // 5. Create new ACTIVE assignment and write it back to Parcel; a failure here rolls everything back
        Instant now = Instant.now();
        Assignment newAssignment = new Assignment(UUID.randomUUID(), parcelId, newCourierId,
                StrategyType.MANUAL, AssignmentStatus.ACTIVE, assignedBy, now,
                limit("Reassigned from " + oldCourierId + ": " + reason));
        assignmentRepository.saveAndFlush(newAssignment);
        parcelClient.assignCourier(parcelId, newCourierId);

        // 6. Increment new courier load
        newCourierWorkload.incrementActive(now);
        CourierWorkload savedNewWorkload = workloadRepository.save(newCourierWorkload);

        // 7. Write outbox event
        recordEvent("parcel.reassigned", parcelId, Map.of(
                "parcelId", parcelId.toString(),
                "courierId", newCourierId.toString(),
                "newCourierId", newCourierId.toString(),
                "oldCourierId", oldCourierId.toString(),
                "previousCourierId", oldCourierId.toString(),
                "reason", reason,
                "reassignedBy", assignedBy.toString()
        ));

        // 8. Broadcast live update
        if (oldCourierWorkload != null) {
            sseEmitterService.broadcast("workload.changed", CourierWorkloadResponse.from(oldCourierWorkload));
        }
        sseEmitterService.broadcast("assignment.reassigned", AssignmentResponse.from(newAssignment));
        sseEmitterService.broadcast("workload.changed", CourierWorkloadResponse.from(savedNewWorkload));

        log.info("Reassigned parcel {} from courier {} to {} by {}: {}",
                parcelId, oldCourierId, newCourierId, assignedBy, reason);
        return AssignmentResponse.from(newAssignment);
    }

    /**
     * Ends the ACTIVE assignment of a parcel that left the courier's hands (delivered, returned, failed, rescheduled or
     * cancelled) and gives the courier's capacity back. Events are delivered at least once, so repeating this for a
     * parcel without an ACTIVE assignment does nothing.
     *
     * @param outcome {@link AssignmentStatus#COMPLETED} or {@link AssignmentStatus#CANCELLED}
     * @return true when an assignment was closed
     */
    @Transactional
    public boolean closeActiveAssignment(UUID parcelId, AssignmentStatus outcome, String reason) {
        if (outcome != AssignmentStatus.COMPLETED && outcome != AssignmentStatus.CANCELLED) {
            throw new IllegalArgumentException("An assignment can only be closed as COMPLETED or CANCELLED, not " + outcome);
        }
        Optional<Assignment> found = assignmentRepository.findByParcelIdAndStatusForUpdate(parcelId, AssignmentStatus.ACTIVE);
        if (found.isEmpty()) {
            log.debug("Parcel {} has no active assignment to close ({})", parcelId, reason);
            return false;
        }

        Assignment assignment = found.get();
        workloadRepository.findByIdForUpdate(assignment.getCourierId()).ifPresent(workload -> {
            workload.decrementActive();
            sseEmitterService.broadcast("workload.changed",
                    CourierWorkloadResponse.from(workloadRepository.save(workload)));
        });

        if (outcome == AssignmentStatus.COMPLETED) {
            assignment.complete(limit(reason));
        } else {
            assignment.cancel(limit(reason));
        }
        assignmentRepository.save(assignment);

        log.info("Closed assignment of parcel {} to courier {} as {}: {}",
                parcelId, assignment.getCourierId(), outcome, reason);
        return true;
    }

    public List<UnassignedParcel> getUnassignedParcels(String zone, String size, int page, int limit) {
        List<UnassignedParcel> raw = parcelClient.getUnassignedParcels(zone, size, page, limit);
        // Exclude any parcel that has an ACTIVE assignment row in database
        return raw.stream()
                .filter(p -> !assignmentRepository.existsByParcelIdAndStatus(p.parcelId(), AssignmentStatus.ACTIVE))
                .toList();
    }

    public List<CourierWorkloadResponse> getCourierWorkloads() {
        return workloadRepository.findAll().stream()
                .map(CourierWorkloadResponse::from)
                .toList();
    }

    public List<AssignmentResponse> getAssignments(UUID parcelId, UUID courierId) {
        if (parcelId != null && courierId != null) {
            return assignmentRepository.findByParcelIdAndCourierIdOrderByAssignedAtDesc(parcelId, courierId)
                    .stream().map(AssignmentResponse::from).toList();
        }
        if (parcelId != null) {
            return assignmentRepository.findByParcelIdOrderByAssignedAtDesc(parcelId)
                    .stream().map(AssignmentResponse::from).toList();
        }
        if (courierId != null) {
            return assignmentRepository.findByCourierIdOrderByAssignedAtDesc(courierId)
                    .stream().map(AssignmentResponse::from).toList();
        }
        return assignmentRepository.findAll().stream()
                .sorted(Comparator.comparing(Assignment::getAssignedAt).reversed())
                .map(AssignmentResponse::from)
                .toList();
    }

    /**
     * Admin-only capacity override for a courier (e.g. van driver).
     */
    @Transactional
    public CourierWorkloadResponse updateCourierCapacity(UUID courierId, int maxActive) {
        if (maxActive <= 0) {
            throw new BadRequestException("maxActive capacity must be greater than zero");
        }
        CourierWorkload workload = workloadRepository.findByIdForUpdate(courierId)
                .orElseThrow(() -> new NotFoundException("Courier " + courierId + " not found"));
        workload.setMaxActive(maxActive);
        CourierWorkload saved = workloadRepository.save(workload);
        log.info("Admin updated capacity for courier {} to {}", courierId, maxActive);
        sseEmitterService.broadcast("workload.changed", CourierWorkloadResponse.from(saved));
        return CourierWorkloadResponse.from(saved);
    }

    /** Stores an event envelope in the outbox; the row id is the eventId of the envelope. */
    private void recordEvent(String eventType, UUID aggregateId, Map<String, Object> data) {
        UUID eventId = UUID.randomUUID();
        Instant now = Instant.now();
        Map<String, Object> envelope = new LinkedHashMap<>();
        envelope.put("eventId", eventId.toString());
        envelope.put("eventType", eventType);
        envelope.put("version", 1);
        envelope.put("occurredAt", now.toString());
        envelope.put("producer", "dispatch-service");
        envelope.put("correlationId", CorrelationIdFilter.currentOrNew());
        envelope.put("aggregateId", aggregateId.toString());
        envelope.put("data", data);
        envelope.put("payload", data);
        try {
            outboxRepository.save(new OutboxEvent(eventId, eventType, aggregateId,
                    objectMapper.writeValueAsString(envelope), now));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Failed to serialize the " + eventType + " event", e);
        }
    }

    private static String limit(String reason) {
        return reason == null || reason.length() <= REASON_MAX_LENGTH ? reason : reason.substring(0, REASON_MAX_LENGTH);
    }
}
