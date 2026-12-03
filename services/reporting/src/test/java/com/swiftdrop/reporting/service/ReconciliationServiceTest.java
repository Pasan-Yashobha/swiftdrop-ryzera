package com.swiftdrop.reporting.service;

import com.swiftdrop.reporting.client.ParcelServiceClient;
import com.swiftdrop.reporting.client.StubParcelServiceClient;
import com.swiftdrop.reporting.config.AppProperties;
import com.swiftdrop.reporting.domain.DailyDeliveryStats;
import com.swiftdrop.reporting.repository.DailyDeliveryStatsRepository;
import com.swiftdrop.reporting.repository.ParcelFactRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ReconciliationServiceTest {

    private static final LocalDate YESTERDAY = LocalDate.of(2026, 11, 5);

    @Mock
    private DailyDeliveryStatsRepository dailyDeliveryStatsRepository;
    @Mock
    private ParcelFactRepository parcelFactRepository;
    @Mock
    private ParcelServiceClient parcelServiceClient;

    private ReconciliationService reconciliationService;

    @BeforeEach
    void setUp() {
        AppProperties properties = new AppProperties();
        properties.setTimezone("Asia/Colombo");
        reconciliationService = new ReconciliationService(dailyDeliveryStatsRepository, parcelFactRepository,
                parcelServiceClient, properties);
    }

    private void reportingCounts(int delivered, int failed) {
        DailyDeliveryStats reportingStats = new DailyDeliveryStats();
        reportingStats.setStatDate(YESTERDAY);
        reportingStats.setDeliveredCount(delivered);
        reportingStats.setFailedCount(failed);
        when(dailyDeliveryStatsRepository.findById(YESTERDAY)).thenReturn(Optional.of(reportingStats));
    }

    @Test
    @DisplayName("T9: Reconciliation flags mismatch when numbers differ")
    void testReconciliationMismatchFlagged() {
        reportingCounts(2, 1); // reporting has 1 failed
        // Parcel service authoritative counts show 2 failed!
        when(parcelServiceClient.getDailyCounts(YESTERDAY))
                .thenReturn(Optional.of(new ParcelServiceClient.ParcelDailyCounts(2, 2)));

        boolean matches = reconciliationService.reconcileDate(YESTERDAY);

        assertThat(matches).isFalse();
        assertThat(reconciliationService.isMismatchDetected()).isTrue();
    }

    @Test
    @DisplayName("Reconciliation passes when numbers match")
    void testReconciliationMatches() {
        reportingCounts(2, 2);
        when(parcelServiceClient.getDailyCounts(YESTERDAY))
                .thenReturn(Optional.of(new ParcelServiceClient.ParcelDailyCounts(2, 2)));

        boolean matches = reconciliationService.reconcileDate(YESTERDAY);

        assertThat(matches).isTrue();
        assertThat(reconciliationService.isMismatchDetected()).isFalse();
        verify(parcelFactRepository, never()).countByDeliveredAtGreaterThanEqualAndDeliveredAtLessThan(any(), any());
    }

    @Test
    @DisplayName("M-26: a mismatch is cleared by the next reconciliation that agrees")
    void mismatchFlagIsClearedByTheNextMatchingRun() {
        reportingCounts(2, 2);
        when(parcelServiceClient.getDailyCounts(YESTERDAY))
                .thenReturn(Optional.of(new ParcelServiceClient.ParcelDailyCounts(5, 2)))
                .thenReturn(Optional.of(new ParcelServiceClient.ParcelDailyCounts(2, 2)));

        reconciliationService.reconcileDate(YESTERDAY);
        assertThat(reconciliationService.isMismatchDetected()).isTrue();

        reconciliationService.reconcileDate(YESTERDAY);
        assertThat(reconciliationService.isMismatchDetected()).isFalse();
    }

    @Test
    @DisplayName("M-26: no counts from the Parcel service is not 'zero parcels': the delivered counter is checked against the parcel facts")
    void withoutParcelCountsTheFactsAreTheReference() {
        reportingCounts(7, 3);
        when(parcelServiceClient.getDailyCounts(YESTERDAY)).thenReturn(Optional.empty());
        when(parcelFactRepository.countByDeliveredAtGreaterThanEqualAndDeliveredAtLessThan(any(), any()))
                .thenReturn(7L);

        boolean matches = reconciliationService.reconcileDate(YESTERDAY);

        // 7 delivered both ways; the 3 failed attempts cannot be rebuilt from facts and are not compared
        assertThat(matches).isTrue();
        assertThat(reconciliationService.isMismatchDetected()).isFalse();
    }

    @Test
    @DisplayName("M-26: a delivered counter that disagrees with the parcel facts is still flagged")
    void withoutParcelCountsADriftingCounterIsFlagged() {
        reportingCounts(8, 0);
        when(parcelServiceClient.getDailyCounts(YESTERDAY)).thenReturn(Optional.empty());
        when(parcelFactRepository.countByDeliveredAtGreaterThanEqualAndDeliveredAtLessThan(any(), any()))
                .thenReturn(7L);

        boolean matches = reconciliationService.reconcileDate(YESTERDAY);

        assertThat(matches).isFalse();
        assertThat(reconciliationService.isMismatchDetected()).isTrue();
    }

    @Test
    @DisplayName("M-26: a quiet day (no counters, no deliveries) is not a discrepancy")
    void quietDayMatches() {
        when(dailyDeliveryStatsRepository.findById(YESTERDAY)).thenReturn(Optional.empty());
        when(parcelServiceClient.getDailyCounts(YESTERDAY)).thenReturn(Optional.empty());
        when(parcelFactRepository.countByDeliveredAtGreaterThanEqualAndDeliveredAtLessThan(any(), any()))
                .thenReturn(0L);

        assertThat(reconciliationService.reconcileDate(YESTERDAY)).isTrue();
        assertThat(reconciliationService.isMismatchDetected()).isFalse();
    }

    @Test
    @DisplayName("The day of the facts is the reporting day (Asia/Colombo), not the UTC day")
    void factWindowIsTheReportingDay() {
        when(dailyDeliveryStatsRepository.findById(YESTERDAY)).thenReturn(Optional.empty());
        when(parcelServiceClient.getDailyCounts(YESTERDAY)).thenReturn(Optional.empty());
        when(parcelFactRepository.countByDeliveredAtGreaterThanEqualAndDeliveredAtLessThan(any(), any()))
                .thenReturn(0L);

        reconciliationService.reconcileDate(YESTERDAY);

        ArgumentCaptor<OffsetDateTime> from = ArgumentCaptor.forClass(OffsetDateTime.class);
        ArgumentCaptor<OffsetDateTime> to = ArgumentCaptor.forClass(OffsetDateTime.class);
        verify(parcelFactRepository).countByDeliveredAtGreaterThanEqualAndDeliveredAtLessThan(from.capture(), to.capture());
        assertThat(from.getValue().toInstant()).isEqualTo(Instant.parse("2026-11-04T18:30:00Z"));
        assertThat(to.getValue().toInstant()).isEqualTo(Instant.parse("2026-11-05T18:30:00Z"));
    }

    @Test
    @DisplayName("The default client has no counts to offer unless some were stubbed")
    void defaultClientGivesNoAnswer() {
        StubParcelServiceClient client = new StubParcelServiceClient();

        assertThat(client.getDailyCounts(YESTERDAY)).isEmpty();

        client.setStubbedCounts(new ParcelServiceClient.ParcelDailyCounts(4, 1));
        assertThat(client.getDailyCounts(YESTERDAY)).contains(new ParcelServiceClient.ParcelDailyCounts(4, 1));
    }
}
