package lk.swiftdrop.pricing.zone;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Which zones border each other. The Dispatch service asks for the neighbours of a pickup zone when no courier of that
 * zone is free; an administrator maintains them. The relation is symmetric and only active zones are listed.
 */
@Service
public class ZoneNeighbourService {
    private final JdbcClient jdbc;
    private final ZoneRepository zones;

    public ZoneNeighbourService(JdbcClient jdbc, ZoneRepository zones) {
        this.jdbc = jdbc;
        this.zones = zones;
    }

    /** The active neighbours of an active zone, ordered by zone code. */
    @Transactional(readOnly = true)
    public List<UUID> neighboursOf(UUID zoneId) {
        requireActive(zoneId, HttpStatus.NOT_FOUND, "Zone not found");
        return jdbc.sql("""
                        SELECT n.neighbour_id
                        FROM zone_neighbour n
                        JOIN zone z ON z.id = n.neighbour_id
                        WHERE n.zone_id = :id AND z.active
                        ORDER BY z.code
                        """)
                .param("id", zoneId)
                .query(UUID.class)
                .list();
    }

    /**
     * Makes {@code neighbourIds} the neighbours of the zone and removes all others. The other side follows, so a zone
     * dropped from the list no longer lists this one either.
     *
     * @throws ResponseStatusException 404 unknown or inactive zone; 400 the zone itself or an unknown or inactive
     *                                 zone among the neighbours
     */
    @Transactional
    public List<UUID> replaceNeighbours(UUID zoneId, Collection<UUID> neighbourIds) {
        requireActive(zoneId, HttpStatus.NOT_FOUND, "Zone not found");
        Set<UUID> wanted = new LinkedHashSet<>(neighbourIds);
        if (wanted.contains(zoneId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A zone cannot be its own neighbour");
        }
        for (UUID neighbour : wanted) {
            requireActive(neighbour, HttpStatus.BAD_REQUEST, "Unknown or inactive neighbour zone");
        }
        jdbc.sql("DELETE FROM zone_neighbour WHERE zone_id = :id OR neighbour_id = :id")
                .param("id", zoneId)
                .update();
        for (UUID neighbour : wanted) {
            insert(zoneId, neighbour);
            insert(neighbour, zoneId);
        }
        return neighboursOf(zoneId);
    }

    private void insert(UUID zoneId, UUID neighbourId) {
        jdbc.sql("INSERT INTO zone_neighbour (zone_id, neighbour_id) VALUES (:zone, :neighbour)")
                .param("zone", zoneId)
                .param("neighbour", neighbourId)
                .update();
    }

    private void requireActive(UUID zoneId, HttpStatus status, String reason) {
        if (!zones.findById(zoneId).map(Zone::isActive).orElse(false)) {
            throw new ResponseStatusException(status, reason);
        }
    }
}
