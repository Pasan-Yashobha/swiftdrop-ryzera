package com.swiftdrop.reporting.service;

import com.swiftdrop.reporting.client.ParcelServiceClient;
import com.swiftdrop.reporting.config.AppProperties;
import com.swiftdrop.reporting.domain.DailyDeliveryStats;
import com.swiftdrop.reporting.repository.DailyDeliveryStatsRepository;
import com.swiftdrop.reporting.repository.ParcelFactRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Service to reconcile daily statistics with the authoritative Parcel Service (brief §6).
 *
 * <p>The flag shown in the summary reports the latest reconciliation: it is raised when the counters of the
 * reconciled day differ from the reference counts and cleared by the next run that agrees. When the Parcel
 * Service gives no counts, the delivered counter is checked against Reporting's own parcel facts (the parcels
 * whose delivered timestamp falls on that day); failed attempts cannot be rebuilt from the facts, so they are
 * only compared with the Parcel Service's numbers.
 */
@Service
public class ReconciliationService {

    private static final Logger log = LoggerFactory.getLogger(ReconciliationService.class);

    private final DailyDeliveryStatsRepository dailyDeliveryStatsRepository;
    private final ParcelFactRepository parcelFactRepository;
    private final ParcelServiceClient parcelServiceClient;
    private final AppProperties appProperties;
    private final AtomicBoolean mismatchDetected = new AtomicBoolean(false);

    public ReconciliationService(
            DailyDeliveryStatsRepository dailyDeliveryStatsRepository,
            ParcelFactRepository parcelFactRepository,
            ParcelServiceClient parcelServiceClient,
            AppProperties appProperties) {
        this.dailyDeliveryStatsRepository = dailyDeliveryStatsRepository;
        this.parcelFactRepository = parcelFactRepository;
        this.parcelServiceClient = parcelServiceClient;
        this.appProperties = appProperties;
    }

    /**
     * Compares delivered and failed counts for a given date with the Parcel service, or with the parcel facts when
     * the Parcel service has no counts.
     *
     * @return true when the counters agree with the reference
     */
    public boolean reconcileDate(LocalDate date) {
        Optional<DailyDeliveryStats> reportingStatsOpt = dailyDeliveryStatsRepository.findById(date);
        int reportingDelivered = reportingStatsOpt.map(DailyDeliveryStats::getDeliveredCount).orElse(0);
        int reportingFailed = reportingStatsOpt.map(DailyDeliveryStats::getFailedCount).orElse(0);

        Optional<ParcelServiceClient.ParcelDailyCounts> parcelCounts = parcelServiceClient.getDailyCounts(date);
        boolean matches;
        if (parcelCounts.isPresent()) {
            int parcelDelivered = parcelCounts.get().deliveredCount();
            int parcelFailed = parcelCounts.get().failedCount();
            matches = (reportingDelivered == parcelDelivered) && (reportingFailed == parcelFailed);
            if (!matches) {
                log.warn("Reconciliation mismatch for {}: Reporting service has [delivered={}, failed={}], Parcel service has [delivered={}, failed={}]",
                        date, reportingDelivered, reportingFailed, parcelDelivered, parcelFailed);
            }
        } else {
            long factDelivered = countDeliveredFacts(date);
            matches = reportingDelivered == factDelivered;
            if (!matches) {
                log.warn("Reconciliation mismatch for {}: delivered counter is {} but {} parcels have a delivered timestamp on that day (Parcel service gave no counts)",
                        date, reportingDelivered, factDelivered);
            }
        }

        if (matches) {
            log.info("Reconciliation successful for date {}: [delivered={}, failed={}]",
                    date, reportingDelivered, reportingFailed);
        }
        mismatchDetected.set(!matches);
        return matches;
    }

    private long countDeliveredFacts(LocalDate date) {
        ZoneId zone = ZoneId.of(appProperties.getTimezone());
        OffsetDateTime from = date.atStartOfDay(zone).toOffsetDateTime();
        OffsetDateTime to = date.plusDays(1).atStartOfDay(zone).toOffsetDateTime();
        return parcelFactRepository.countByDeliveredAtGreaterThanEqualAndDeliveredAtLessThan(from, to);
    }

    public boolean isMismatchDetected() {
        return mismatchDetected.get();
    }

    public void setMismatchDetected(boolean mismatch) {
        this.mismatchDetected.set(mismatch);
    }
}
