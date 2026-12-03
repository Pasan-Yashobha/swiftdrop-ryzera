package com.swiftdrop.reporting.client;

import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.Optional;

/**
 * The Parcel Service has no endpoint for daily counts yet, so there is nothing to ask: this client gives no
 * answer unless counts were stubbed (tests). The reconciliation then checks the counters against Reporting's own
 * parcel facts instead of against an invented "0 delivered, 0 failed".
 */
@Component
public class StubParcelServiceClient implements ParcelServiceClient {

    private ParcelDailyCounts stubbedCounts;

    public void setStubbedCounts(ParcelDailyCounts stubbedCounts) {
        this.stubbedCounts = stubbedCounts;
    }

    @Override
    public Optional<ParcelDailyCounts> getDailyCounts(LocalDate date) {
        return Optional.ofNullable(stubbedCounts);
    }
}
