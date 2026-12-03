package com.swiftdrop.reporting.client;

import java.time.LocalDate;
import java.util.Optional;

/**
 * Interface to query the Parcel Service for reconciliation (brief §6).
 */
public interface ParcelServiceClient {

    record ParcelDailyCounts(int deliveredCount, int failedCount) {}

    /**
     * The delivered and failed counts of one day as the Parcel Service has them.
     *
     * @return empty when the Parcel Service cannot say (no such endpoint, not reachable): that is "no answer",
     *         never "zero parcels"
     */
    Optional<ParcelDailyCounts> getDailyCounts(LocalDate date);
}
