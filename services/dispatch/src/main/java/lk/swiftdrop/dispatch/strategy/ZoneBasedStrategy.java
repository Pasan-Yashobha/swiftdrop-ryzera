package lk.swiftdrop.dispatch.strategy;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lk.swiftdrop.dispatch.client.PricingZoneClient;
import lk.swiftdrop.dispatch.domain.CourierWorkload;
import lk.swiftdrop.dispatch.domain.StrategyType;
import lk.swiftdrop.dispatch.dto.UnassignedParcel;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Zone-based strategy:
 * 1. Couriers whose home zone matches the parcel's pickup zone first (least-loaded among them).
 * 2. If none free, couriers in neighbouring zones (least-loaded among them).
 * 3. If still none, parcel remains unassigned.
 * The zone of a parcel (Parcel service) and the neighbours of a zone (Pricing service) are not provided by those
 * services yet. Whenever one of them is unknown the strategy degrades to the least-loaded courier and says so in the log.
 */
@Component
public class ZoneBasedStrategy extends AbstractCapacityAwareStrategy {

    private static final Logger log = LoggerFactory.getLogger(ZoneBasedStrategy.class);

    private static final Comparator<CourierWorkload> LEAST_LOADED_COMPARATOR = Comparator
            .comparingInt(CourierWorkload::getActiveDeliveries)
            .thenComparing(CourierWorkload::getLastAssignedAt, Comparator.nullsFirst(Comparator.naturalOrder()));

    private final PricingZoneClient pricingZoneClient;

    public ZoneBasedStrategy(PricingZoneClient pricingZoneClient) {
        this.pricingZoneClient = pricingZoneClient;
    }

    @Override
    public StrategyType type() {
        return StrategyType.ZONE_BASED;
    }

    @Override
    protected Optional<CourierWorkload> pick(UnassignedParcel parcel, List<CourierWorkload> eligible) {
        UUID pickupZone = parcel.pickupZone();
        if (pickupZone == null) {
            log.info("Parcel {} has no pickup zone: ZONE_BASED falls back to the least-loaded courier", parcel.parcelId());
            return leastLoaded(eligible);
        }

        // 1. Couriers in the exact same zone
        List<CourierWorkload> sameZone = eligible.stream()
                .filter(c -> pickupZone.equals(c.getZoneId()))
                .toList();
        if (!sameZone.isEmpty()) {
            return leastLoaded(sameZone);
        }

        // 2. Couriers in neighbouring zones
        Optional<Set<UUID>> neighbours = pricingZoneClient.getNeighbours(pickupZone);
        if (neighbours.isEmpty()) {
            log.info("Neighbouring zones of zone {} are unknown: ZONE_BASED falls back to the least-loaded courier for parcel {}",
                    pickupZone, parcel.parcelId());
            return leastLoaded(eligible);
        }
        List<CourierWorkload> neighbouringCouriers = eligible.stream()
                .filter(c -> c.getZoneId() != null && neighbours.get().contains(c.getZoneId()))
                .toList();
        if (!neighbouringCouriers.isEmpty()) {
            return leastLoaded(neighbouringCouriers);
        }

        // 3. None available in same or neighbouring zones
        return Optional.empty();
    }

    private static Optional<CourierWorkload> leastLoaded(List<CourierWorkload> couriers) {
        return couriers.stream().min(LEAST_LOADED_COMPARATOR);
    }
}
