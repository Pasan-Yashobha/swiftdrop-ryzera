package lk.swiftdrop.pricing.estimate;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Accepts a quote when the Parcel service confirms a booking (contract agreed with Member 4).
 *
 * <p>Everything happens in one transaction: the quote row is locked ({@code FOR UPDATE}) so that two concurrent or
 * retried accepts of the same quote run one after the other, and the second one simply returns the first result.
 * Only the first accept uses up the promo code, with a single conditional {@code UPDATE}, so the last use of a code
 * cannot be taken twice.
 */
@Service
public class QuoteAcceptanceService {
    private static final ZoneId SRI_LANKA = ZoneId.of("Asia/Colombo");

    private final JdbcClient jdbc;
    private final Clock clock;

    public QuoteAcceptanceService(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** What a booking says it is for. A null field is not checked. */
    public record Booking(String requestedBy, BigDecimal weightKg, EstimateRequest.SizeClass sizeClass,
                          EstimateRequest.DeliveryType deliveryType) { }

    @Transactional
    public AcceptedQuote accept(UUID quoteId, UUID parcelId) {
        return accept(quoteId, parcelId, null);
    }

    /**
     * @param parcelId the parcel this quote prices; optional, but once recorded a different parcel is refused
     * @param booking  the booking this quote is used for; when given it must be what the quote was calculated for
     *                 (who asked for it, weight, size and delivery type). The check comes before anything is
     *                 changed, so a mismatching booking does not use up the quote or its promo code
     * @throws ResponseStatusException 404 unknown quote, 410 expired quote, 409 promo used up or quote taken,
     *                                 422 the booking is not what the quote prices
     */
    @Transactional
    public AcceptedQuote accept(UUID quoteId, UUID parcelId, Booking booking) {
        QuoteRow quote = jdbc.sql("""
                        SELECT q.id, q.accepted_at, q.accepted_parcel_id, q.expires_at, q.promo_code_id,
                               q.promo_code, q.strategy_used, q.currency, q.base_amount, q.weight_amount,
                               q.size_amount, q.express_amount, q.discount_amount, q.total_amount,
                               q.requested_by, q.weight_kg, q.size_class,
                               q.origin_zone_id, q.destination_zone_id,
                               o.code AS origin_code, d.code AS destination_code
                        FROM fee_quote q
                        JOIN zone o ON o.id = q.origin_zone_id
                        JOIN zone d ON d.id = q.destination_zone_id
                        WHERE q.id = :id
                        FOR UPDATE OF q
                        """)
                .param("id", quoteId)
                .query(QuoteRow.class)
                .optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Quote not found"));

        if (booking != null) {
            requireMatch(quote, booking);
        }
        if (quote.acceptedAt() != null) {
            UUID earlierParcel = quote.acceptedParcelId();
            if (parcelId != null && earlierParcel != null && !earlierParcel.equals(parcelId)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "This quote was already accepted for another parcel");
            }
            if (parcelId != null && earlierParcel == null) {
                jdbc.sql("UPDATE fee_quote SET accepted_parcel_id = :parcel WHERE id = :id")
                        .param("parcel", parcelId, java.sql.Types.OTHER)
                        .param("id", quoteId)
                        .update();
                earlierParcel = parcelId;
            }
            return response(quote, quote.acceptedAt().toInstant(), earlierParcel);
        }

        Instant now = clock.instant();
        if (!quote.expiresAt().toInstant().isAfter(now)) {
            throw new ResponseStatusException(HttpStatus.GONE, "This quote has expired; request a new estimate");
        }
        if (quote.promoCodeId() != null) {
            redeemPromo(quote.promoCodeId(), now);
        }
        jdbc.sql("UPDATE fee_quote SET accepted_at = :now, accepted_parcel_id = :parcel WHERE id = :id")
                .param("now", Timestamp.from(now))
                .param("parcel", parcelId, java.sql.Types.OTHER)
                .param("id", quoteId)
                .update();
        return response(quote, now, parcelId);
    }

    /** One use of the code, only if it is still usable; otherwise the booking must be priced again. */
    private void redeemPromo(UUID promoId, Instant now) {
        LocalDate today = now.atZone(SRI_LANKA).toLocalDate();
        int updated = jdbc.sql("""
                        UPDATE promo_code
                        SET used_count = used_count + 1, version = version + 1, updated_at = :now
                        WHERE id = :id AND active
                          AND (max_uses IS NULL OR used_count < max_uses)
                          AND valid_from <= :today AND (valid_to IS NULL OR valid_to > :today)
                        """)
                .param("now", Timestamp.from(now))
                .param("id", promoId)
                .param("today", today)
                .update();
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "The promo code can no longer be used; request a new estimate");
        }
    }

    /** The quote is only for the person who asked for it, for the weight, size and delivery type it was priced for. */
    private static void requireMatch(QuoteRow quote, Booking booking) {
        if (booking.requestedBy() != null && !booking.requestedBy().equals(quote.requestedBy())) {
            throw mismatch("This quote was issued to someone else");
        }
        if (booking.weightKg() != null && booking.weightKg().compareTo(quote.weightKg()) != 0) {
            throw mismatch("The booked weight differs from the quoted weight");
        }
        if (booking.sizeClass() != null && !booking.sizeClass().name().equals(quote.sizeClass())) {
            throw mismatch("The booked size differs from the quoted size");
        }
        if (booking.deliveryType() != null && !booking.deliveryType().name().equals(quote.strategyUsed())) {
            throw mismatch("The booked delivery type differs from the quoted delivery type");
        }
    }

    private static ResponseStatusException mismatch(String reason) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, reason + "; request a new estimate");
    }

    private static AcceptedQuote response(QuoteRow quote, Instant acceptedAt, UUID parcelId) {
        return new AcceptedQuote(quote.id(), parcelId, acceptedAt, quote.originCode(), quote.destinationCode(),
                quote.strategyUsed(), quote.promoCode(), quote.currency(),
                new AcceptedQuote.Pricing(quote.baseAmount(), quote.weightAmount(), quote.sizeAmount(),
                        quote.expressAmount(), quote.discountAmount(), quote.totalAmount()),
                quote.originZoneId(), quote.destinationZoneId(), quote.weightKg(), quote.sizeClass());
    }

    /** One row of the query above; JdbcClient maps the snake_case columns onto these names. */
    record QuoteRow(UUID id, Timestamp acceptedAt, UUID acceptedParcelId, Timestamp expiresAt, UUID promoCodeId,
                    String promoCode, String strategyUsed, String currency, BigDecimal baseAmount,
                    BigDecimal weightAmount, BigDecimal sizeAmount, BigDecimal expressAmount,
                    BigDecimal discountAmount, BigDecimal totalAmount, String requestedBy, BigDecimal weightKg,
                    String sizeClass, UUID originZoneId, UUID destinationZoneId, String originCode,
                    String destinationCode) { }
}
