package com.swiftdrop.reporting.event;

import com.swiftdrop.reporting.domain.DailyDeliveryStats;
import com.swiftdrop.reporting.domain.ParcelFact;
import com.swiftdrop.reporting.dto.CourierPerformanceResponse;
import com.swiftdrop.reporting.dto.MerchantOrdersResponse;
import com.swiftdrop.reporting.dto.ZoneStatsResponse;
import com.swiftdrop.reporting.repository.DailyDeliveryStatsRepository;
import com.swiftdrop.reporting.repository.ParcelFactRepository;
import com.swiftdrop.reporting.repository.ProcessedEventRepository;
import com.swiftdrop.reporting.service.ReportQueryService;
import com.swiftdrop.reporting.testsupport.AbstractIntegrationTest;
import com.swiftdrop.reporting.testsupport.ParcelEnvelopes;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * C-02, end to end: messages exactly as the Parcel service publishes them (envelope with {@code data}; parcel.assigned
 * as Dispatch publishes it) go through the real consumer, the real Jackson mapper of the application, the handler and
 * PostgreSQL, and end up in the facts, the daily counters and the reports. Before the fix every one of these events
 * had no body, so nothing was counted.
 */
@Testcontainers
class ParcelEventConsumePathTest extends AbstractIntegrationTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");

    @Autowired
    private ReportingEventConsumer consumer;
    @Autowired
    private ParcelFactRepository parcelFacts;
    @Autowired
    private DailyDeliveryStatsRepository dailyStats;
    @Autowired
    private ProcessedEventRepository processedEvents;
    @Autowired
    private ReportQueryService reports;

    private static final LocalDate DAY = LocalDate.of(2026, 11, 5);
    private static final UUID MERCHANT = UUID.fromString("9a1e6d3c-52a4-4c3b-8d0e-7b2f4a6c1d55");
    private static final UUID COURIER = UUID.fromString("c0000001-0000-0000-0000-000000000001");
    private static final UUID PICKUP_ZONE = UUID.fromString("22222222-2222-2222-2222-222222222221");
    private static final UUID DROPOFF_ZONE = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final String CUSTOMER = "7e2f9a10-3c5d-4b8a-9e61-0d4f2a8c6b33";

    private void deliver(String json) {
        consumer.onMessage(ParcelEnvelopes.message(json));
    }

    @Test
    @DisplayName("created, assigned, picked up, in transit, out for delivery, delivered, failed and cancelled parcels are reported")
    void parcelLifecycleFromParcelServiceEnvelopes() {
        UUID delivered = UUID.randomUUID();
        UUID failed = UUID.randomUUID();
        UUID cancelled = UUID.randomUUID();

        // parcel 1: a merchant booking with the zone ids and fee Reporting reads, delivered 40 minutes after OFD
        deliver(ParcelEnvelopes.createdWithZonesAndFee("2026-11-05T08:00:00.123456Z", delivered, "SD260001ABC",
                MERCHANT, PICKUP_ZONE, DROPOFF_ZONE, "450.00"));
        deliver(ParcelEnvelopes.assigned("2026-11-05T08:15:00.234567Z", delivered, COURIER));
        deliver(ParcelEnvelopes.status("2026-11-05T08:30:00.345678Z", delivered, "SD260001ABC", "ASSIGNED",
                "PICKED_UP", COURIER, CUSTOMER, MERCHANT));
        deliver(ParcelEnvelopes.status("2026-11-05T08:45:00.456789Z", delivered, "SD260001ABC", "PICKED_UP",
                "IN_TRANSIT", COURIER, CUSTOMER, MERCHANT));
        deliver(ParcelEnvelopes.status("2026-11-05T09:00:00.567891Z", delivered, "SD260001ABC", "IN_TRANSIT",
                "OUT_FOR_DELIVERY", COURIER, CUSTOMER, MERCHANT));
        String deliveredMessage = ParcelEnvelopes.delivered("2026-11-05T09:40:00.678912Z", delivered, "SD260001ABC",
                COURIER, CUSTOMER, MERCHANT);
        deliver(deliveredMessage);

        // parcel 2: a customer booking in today's Parcel shape (no merchant, no zones, no fee), one failed attempt
        deliver(ParcelEnvelopes.createdByCustomer("2026-11-05T08:05:00Z", failed, "SD260002XYZ", CUSTOMER));
        deliver(ParcelEnvelopes.assigned("2026-11-05T08:20:00Z", failed, COURIER));
        deliver(ParcelEnvelopes.failed("2026-11-05T10:00:00Z", failed, "SD260002XYZ", COURIER, CUSTOMER, "NOT_HOME"));

        // parcel 3: cancelled by the customer
        deliver(ParcelEnvelopes.createdByCustomer("2026-11-05T08:10:00Z", cancelled, "SD260003QRS", CUSTOMER));
        deliver(ParcelEnvelopes.cancelled("2026-11-05T08:40:00Z", cancelled, "SD260003QRS", CUSTOMER, "changed my mind"));

        // facts
        ParcelFact fact = parcelFacts.findById(delivered).orElseThrow();
        assertThat(fact.getCurrentStatus()).isEqualTo("DELIVERED");
        assertThat(fact.getTrackingNo()).isEqualTo("SD260001ABC");
        assertThat(fact.getMerchantId()).isEqualTo(MERCHANT);
        assertThat(fact.getCourierId()).isEqualTo(COURIER);
        assertThat(fact.getPickupZoneId()).isEqualTo(PICKUP_ZONE);
        assertThat(fact.getDropoffZoneId()).isEqualTo(DROPOFF_ZONE);
        assertThat(fact.getFee()).isEqualByComparingTo("450.00");
        assertThat(fact.getOfdAt()).isNotNull();
        assertThat(fact.getDeliveredAt()).isNotNull();
        assertThat(parcelFacts.findById(failed).orElseThrow().getCurrentStatus()).isEqualTo("FAILED");
        assertThat(parcelFacts.findById(failed).orElseThrow().getMerchantId()).isNull();
        assertThat(parcelFacts.findById(cancelled).orElseThrow().getCurrentStatus()).isEqualTo("CANCELLED");

        // company counters of the day
        DailyDeliveryStats day = dailyStats.findById(DAY).orElseThrow();
        assertThat(day.getCreatedCount()).isEqualTo(3);
        assertThat(day.getDeliveredCount()).isEqualTo(1);
        assertThat(day.getFailedCount()).isEqualTo(1);
        assertThat(day.getCancelledCount()).isEqualTo(1);

        // courier, zone and merchant reports
        CourierPerformanceResponse courier = reports.getCourierPerformance(DAY, DAY, null).stream()
                .filter(c -> c.courierId().equals(COURIER)).findFirst().orElseThrow();
        assertThat(courier.assignedCount()).isEqualTo(2);
        assertThat(courier.deliveredCount()).isEqualTo(1);
        assertThat(courier.failedAttempts()).isEqualTo(1);
        assertThat(courier.totalMinutes()).isEqualTo(40L);

        List<ZoneStatsResponse> zones = reports.getZoneStats(DAY, DAY);
        assertThat(zones).singleElement().satisfies(zone -> {
            assertThat(zone.zoneId()).isEqualTo(DROPOFF_ZONE);
            assertThat(zone.createdCount()).isEqualTo(1);
            assertThat(zone.deliveredCount()).isEqualTo(1);
            assertThat(zone.feeTotal()).isEqualByComparingTo(new BigDecimal("450.00"));
        });

        MerchantOrdersResponse merchant = reports.getMerchantOrders(DAY, DAY, MERCHANT);
        assertThat(merchant.totalCreated()).isEqualTo(1);
        assertThat(merchant.totalDelivered()).isEqualTo(1);
        assertThat(merchant.totalFailed()).isZero();

        // at-least-once delivery: the same message again changes nothing
        long processed = processedEvents.count();
        assertThat(processed).isEqualTo(11);
        deliver(deliveredMessage);
        assertThat(processedEvents.count()).isEqualTo(processed);
        assertThat(dailyStats.findById(DAY).orElseThrow().getDeliveredCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("an envelope that only has the old payload field is still reported")
    void legacyPayloadEnvelopeStillWorks() {
        UUID parcelId = UUID.randomUUID();
        deliver("""
                {"eventId":"%s","eventType":"parcel.created","occurredAt":"2026-11-05T08:00:00Z",
                 "payload":{"parcelId":"%s","trackingNo":"SD260009OLD","merchantId":"%s"}}
                """.formatted(UUID.randomUUID(), parcelId, MERCHANT));

        assertThat(parcelFacts.findById(parcelId)).isPresent();
        assertThat(dailyStats.findById(DAY).orElseThrow().getCreatedCount()).isEqualTo(1);
    }
}
