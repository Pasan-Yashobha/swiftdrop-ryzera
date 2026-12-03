package lk.swiftdrop.courier.repository;

import java.util.List;
import java.util.UUID;
import lk.swiftdrop.courier.domain.OutboxEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface OutboxEventRepository extends JpaRepository<OutboxEvent, UUID> {

    /** The oldest events that were not published yet, oldest first. */
    List<OutboxEvent> findTop50BySentAtIsNullOrderByCreatedAtAsc();
}
