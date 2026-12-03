package lk.swiftdrop.pricing.estimate;

import jakarta.validation.Valid;
import java.math.BigDecimal;
import java.util.UUID;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Service-to-service API (X-Internal-Token, see SecurityConfig). The Parcel service calls it once a booking is
 * confirmed; retries with the same quote are safe and return the same snapshot. For a booking that comes without a
 * quote (a merchant order) it first asks for one with {@code POST /internal/quotes}.
 */
@RestController
public class InternalQuoteController {
    private final QuoteAcceptanceService acceptance;
    private final FeeEstimationService estimates;

    public InternalQuoteController(QuoteAcceptanceService acceptance, FeeEstimationService estimates) {
        this.acceptance = acceptance;
        this.estimates = estimates;
    }

    @PostMapping("/internal/quotes")
    public EstimateResponse create(@Valid @RequestBody InternalQuoteRequest request) {
        return estimates.estimateForBooking(request);
    }

    @PostMapping("/internal/quotes/{quoteId}/accept")
    public AcceptedQuote accept(@PathVariable UUID quoteId, @RequestBody(required = false) AcceptRequest body) {
        if (body == null) {
            return acceptance.accept(quoteId, null);
        }
        return acceptance.accept(quoteId, body.parcelId(), body.booking());
    }

    /**
     * The body is optional. {@code parcelId} links the quote to the booked parcel. The other fields say what is being
     * booked: when they are present they must match the quote, which is only for the person who asked for it
     * ({@code requestedBy}), for that weight, size and delivery type.
     */
    public record AcceptRequest(UUID parcelId, String requestedBy, BigDecimal weightKg,
                                EstimateRequest.SizeClass sizeClass, EstimateRequest.DeliveryType deliveryType) {

        QuoteAcceptanceService.Booking booking() {
            if (requestedBy == null && weightKg == null && sizeClass == null && deliveryType == null) {
                return null;
            }
            return new QuoteAcceptanceService.Booking(requestedBy, weightKg, sizeClass, deliveryType);
        }
    }
}
