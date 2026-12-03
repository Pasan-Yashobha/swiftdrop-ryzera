package lk.swiftdrop.parcel.parcel.dto;

import java.math.BigDecimal;
import java.util.UUID;
import lk.swiftdrop.parcel.parcel.ParcelStatus;

/**
 * {@code GET /internal/parcels/{parcelId}}. The first five fields are what the Document service reads for a receipt;
 * the rest tells where the parcel stands for services that act on it (Dispatch, Courier). {@code merchantId} and
 * {@code customerId} are present only for the kind of parcel it is; the zone ids are null for parcels booked before
 * zones were stored.
 */
public record InternalParcelDetailResponse(
        UUID parcelId,
        String trackingNo,
        String customerId,
        PriceBreakdownDto pricing,
        String currency,
        ParcelStatus status,
        String courierId,
        UUID merchantId,
        UUID pickupZoneId,
        UUID dropoffZoneId) {

    public record PriceBreakdownDto(
            BigDecimal baseAmount,
            BigDecimal weightAmount,
            BigDecimal sizeAmount,
            BigDecimal expressAmount,
            BigDecimal discountAmount,
            BigDecimal totalAmount) {
    }
}
