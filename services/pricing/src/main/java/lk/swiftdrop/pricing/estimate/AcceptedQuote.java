package lk.swiftdrop.pricing.estimate;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

/**
 * The confirmed price of a booking, returned to the Parcel service when it accepts a quote. Parcel stores it and
 * puts {@code pricing} into its {@code parcel.status.delivered} event, which is exactly what the Document service
 * reads to make the receipt (same field names). {@code originZoneId} and {@code destinationZoneId} are the zone ids
 * Parcel puts into {@code parcel.created} for the Reporting and Dispatch services; {@code weightKg} and
 * {@code sizeClass} are what the price was calculated for.
 */
public record AcceptedQuote(UUID quoteId, UUID parcelId, Instant acceptedAt, String originZone,
                            String destinationZone, String strategyUsed, String promoCode, String currency,
                            Pricing pricing, UUID originZoneId, UUID destinationZoneId, BigDecimal weightKg,
                            String sizeClass) {

    public record Pricing(BigDecimal baseAmount, BigDecimal weightAmount, BigDecimal sizeAmount,
                          BigDecimal expressAmount, BigDecimal discountAmount, BigDecimal totalAmount) { }
}
