package lk.swiftdrop.parcel.pricing;

import java.math.BigDecimal;
import java.util.UUID;

/**
 * The price of an accepted quote. {@code originZoneId} and {@code destinationZoneId} are Pricing's zone ids of the
 * route (null when Pricing does not tell).
 */
public record PricingSnapshot(
        UUID quoteId,
        BigDecimal baseAmount,
        BigDecimal weightAmount,
        BigDecimal sizeAmount,
        BigDecimal expressAmount,
        BigDecimal discountAmount,
        BigDecimal totalAmount,
        String currency,
        UUID originZoneId,
        UUID destinationZoneId) {

    public static PricingSnapshot of(UUID quoteId, BigDecimal base, BigDecimal weight, BigDecimal size,
                                     BigDecimal express, BigDecimal discount, BigDecimal total, String currency) {
        return of(quoteId, base, weight, size, express, discount, total, currency, null, null);
    }

    public static PricingSnapshot of(UUID quoteId, BigDecimal base, BigDecimal weight, BigDecimal size,
                                     BigDecimal express, BigDecimal discount, BigDecimal total, String currency,
                                     UUID originZoneId, UUID destinationZoneId) {
        return new PricingSnapshot(
                quoteId,
                base != null ? base : BigDecimal.ZERO,
                weight != null ? weight : BigDecimal.ZERO,
                size != null ? size : BigDecimal.ZERO,
                express != null ? express : BigDecimal.ZERO,
                discount != null ? discount : BigDecimal.ZERO,
                total != null ? total : BigDecimal.ZERO,
                currency != null ? currency : "LKR",
                originZoneId,
                destinationZoneId
        );
    }
}
