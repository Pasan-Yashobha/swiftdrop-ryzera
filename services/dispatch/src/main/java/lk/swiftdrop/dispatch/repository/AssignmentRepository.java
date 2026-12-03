package lk.swiftdrop.dispatch.repository;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lk.swiftdrop.dispatch.domain.Assignment;
import lk.swiftdrop.dispatch.domain.AssignmentStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

@Repository
public interface AssignmentRepository extends JpaRepository<Assignment, UUID> {

    Optional<Assignment> findByParcelIdAndStatus(UUID parcelId, AssignmentStatus status);

    /** Locks the row, so that a reassignment and the closing of the same assignment cannot run at the same time. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT a FROM Assignment a WHERE a.parcelId = :parcelId AND a.status = :status")
    Optional<Assignment> findByParcelIdAndStatusForUpdate(@Param("parcelId") UUID parcelId,
                                                          @Param("status") AssignmentStatus status);

    List<Assignment> findByParcelIdOrderByAssignedAtDesc(UUID parcelId);

    List<Assignment> findByCourierIdOrderByAssignedAtDesc(UUID courierId);

    List<Assignment> findByParcelIdAndCourierIdOrderByAssignedAtDesc(UUID parcelId, UUID courierId);

    boolean existsByParcelIdAndStatus(UUID parcelId, AssignmentStatus status);
}

