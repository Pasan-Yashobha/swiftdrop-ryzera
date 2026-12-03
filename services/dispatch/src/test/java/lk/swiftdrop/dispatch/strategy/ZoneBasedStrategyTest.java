package lk.swiftdrop.dispatch.strategy;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lk.swiftdrop.dispatch.client.PricingZoneClient;
import lk.swiftdrop.dispatch.domain.CourierWorkload;
import lk.swiftdrop.dispatch.domain.StrategyType;
import lk.swiftdrop.dispatch.dto.UnassignedParcel;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ZoneBasedStrategyTest {

    private PricingZoneClient pricingZoneClient;
    private ZoneBasedStrategy strategy;

    private final UUID colomboZone = UUID.randomUUID();
    private final UUID gampahaZone = UUID.randomUUID();
    private final UUID kandyZone = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        pricingZoneClient = Mockito.mock(PricingZoneClient.class);
        strategy = new ZoneBasedStrategy(pricingZoneClient);
    }

    @Test
    @DisplayName("Strategy type should be ZONE_BASED")
    void strategyType() {
        assertThat(strategy.type()).isEqualTo(StrategyType.ZONE_BASED);
    }

    @Test
    @DisplayName("Prefers courier whose home zone matches parcel pickup zone")
    void prefersExactZoneMatch() {
        CourierWorkload colomboCourier = new CourierWorkload(UUID.randomUUID(), colomboZone, 3, 8, true, null);
        CourierWorkload gampahaCourier = new CourierWorkload(UUID.randomUUID(), gampahaZone, 1, 8, true, null);

        UnassignedParcel parcel = createParcel(colomboZone);
        Optional<CourierWorkload> chosen = strategy.selectCourier(parcel, List.of(colomboCourier, gampahaCourier));

        assertThat(chosen).isPresent();
        assertThat(chosen.get().getCourierId()).isEqualTo(colomboCourier.getCourierId());
        verifyNoInteractions(pricingZoneClient);
    }

    @Test
    @DisplayName("Falls back to neighbouring zone courier when exact zone has no free couriers")
    void fallsBackToNeighbouringZone() {
        when(pricingZoneClient.getNeighbours(colomboZone)).thenReturn(Optional.of(Set.of(gampahaZone)));

        // Colombo courier is at max capacity (8/8)
        CourierWorkload colomboCourier = new CourierWorkload(UUID.randomUUID(), colomboZone, 8, 8, true, null);
        CourierWorkload gampahaCourier = new CourierWorkload(UUID.randomUUID(), gampahaZone, 2, 8, true, null);
        CourierWorkload kandyCourier = new CourierWorkload(UUID.randomUUID(), kandyZone, 1, 8, true, null);

        UnassignedParcel parcel = createParcel(colomboZone);
        Optional<CourierWorkload> chosen = strategy.selectCourier(parcel, List.of(colomboCourier, gampahaCourier, kandyCourier));

        assertThat(chosen).isPresent();
        assertThat(chosen.get().getCourierId()).isEqualTo(gampahaCourier.getCourierId());
    }

    @Test
    @DisplayName("Returns empty when neither exact zone nor known neighbouring zones have available couriers")
    void returnsEmptyWhenNoZoneMatch() {
        when(pricingZoneClient.getNeighbours(colomboZone)).thenReturn(Optional.of(Set.of(gampahaZone)));

        // Only Kandy courier available (not a neighbour of Colombo)
        CourierWorkload kandyCourier = new CourierWorkload(UUID.randomUUID(), kandyZone, 1, 8, true, null);

        UnassignedParcel parcel = createParcel(colomboZone);
        Optional<CourierWorkload> chosen = strategy.selectCourier(parcel, List.of(kandyCourier));

        assertThat(chosen).isEmpty();
    }

    @Test
    @DisplayName("A zone that is known to have no neighbours leaves the parcel unassigned")
    void knownEmptyNeighboursLeaveTheParcelUnassigned() {
        when(pricingZoneClient.getNeighbours(colomboZone)).thenReturn(Optional.of(Set.of()));
        CourierWorkload kandyCourier = new CourierWorkload(UUID.randomUUID(), kandyZone, 1, 8, true, null);

        assertThat(strategy.selectCourier(createParcel(colomboZone), List.of(kandyCourier))).isEmpty();
    }

    @Test
    @DisplayName("Neighbours unknown (Pricing does not provide them): degrades to the least-loaded courier")
    void unknownNeighboursFallBackToLeastLoaded() {
        when(pricingZoneClient.getNeighbours(colomboZone)).thenReturn(Optional.empty());
        CourierWorkload busy = new CourierWorkload(UUID.randomUUID(), kandyZone, 5, 8, true, null);
        CourierWorkload idle = new CourierWorkload(UUID.randomUUID(), gampahaZone, 1, 8, true, null);

        Optional<CourierWorkload> chosen = strategy.selectCourier(createParcel(colomboZone), List.of(busy, idle));

        assertThat(chosen).containsSame(idle);
    }

    @Test
    @DisplayName("Parcel without a pickup zone (Parcel does not provide it yet): least-loaded courier, Pricing not asked")
    void parcelWithoutZoneFallsBackToLeastLoaded() {
        CourierWorkload busy = new CourierWorkload(UUID.randomUUID(), kandyZone, 5, 8, true, null);
        CourierWorkload idle = new CourierWorkload(UUID.randomUUID(), gampahaZone, 1, 8, true, null);

        Optional<CourierWorkload> chosen = strategy.selectCourier(createParcel(null), List.of(busy, idle));

        assertThat(chosen).containsSame(idle);
        verifyNoInteractions(pricingZoneClient);
    }

    @Test
    @DisplayName("Offline or full couriers are never chosen, even when nothing is known about zones")
    void fallbackStillRespectsEligibility() {
        CourierWorkload offline = new CourierWorkload(UUID.randomUUID(), colomboZone, 0, 8, false, null);
        CourierWorkload full = new CourierWorkload(UUID.randomUUID(), colomboZone, 8, 8, true, null);

        assertThat(strategy.selectCourier(createParcel(null), List.of(offline, full))).isEmpty();
    }

    private UnassignedParcel createParcel(UUID zone) {
        return new UnassignedParcel(UUID.randomUUID(), "SWD-ZONE-TEST", zone, "Area", "MEDIUM", 2.0, Instant.now());
    }
}
