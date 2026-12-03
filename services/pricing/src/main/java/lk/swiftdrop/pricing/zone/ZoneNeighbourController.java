package lk.swiftdrop.pricing.zone;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Zone neighbours: read by the Dispatch service (service-to-service, X-Internal-Token, see SecurityConfig) and
 * maintained by administrators.
 */
@RestController
public class ZoneNeighbourController {
    private final ZoneNeighbourService neighbours;

    public ZoneNeighbourController(ZoneNeighbourService neighbours) {
        this.neighbours = neighbours;
    }

    /** A JSON array of zone ids, [] when the zone has no neighbours; 404 for an unknown or inactive zone. */
    @GetMapping("/internal/zones/{zoneId}/neighbours")
    public List<UUID> neighbours(@PathVariable UUID zoneId) {
        return neighbours.neighboursOf(zoneId);
    }

    @GetMapping("/api/v1/admin/zones/{id}/neighbours")
    public NeighboursResponse adminNeighbours(@PathVariable UUID id) {
        return new NeighboursResponse(id, neighbours.neighboursOf(id));
    }

    @PutMapping("/api/v1/admin/zones/{id}/neighbours")
    public NeighboursResponse replace(@PathVariable UUID id, @Valid @RequestBody NeighboursRequest request) {
        return new NeighboursResponse(id, neighbours.replaceNeighbours(id, request.neighbourIds()));
    }

    public record NeighboursRequest(@NotNull @Size(max = 100) List<@NotNull UUID> neighbourIds) { }

    public record NeighboursResponse(UUID zoneId, List<UUID> neighbourIds) { }
}
