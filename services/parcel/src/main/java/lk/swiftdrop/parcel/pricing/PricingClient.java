package lk.swiftdrop.parcel.pricing;

import java.util.UUID;

public interface PricingClient {

    /**
     * Accepts a pricing quote via Member 05's Pricing Service contract (POST
     * /internal/quotes/{quoteId}/accept). Pricing checks that the booking is what the quote was made for (its
     * owner, weight, size and delivery type) before it accepts, and ties the quote to the parcel.
     *
     * @param quoteId  Quote UUID from Pricing Service
     * @param parcelId Parcel UUID associated with the accepted quote
     * @param booking  What is being booked; the quote must be for exactly this
     * @return Accepted pricing breakdown snapshot
     * @throws lk.swiftdrop.parcel.common.UnprocessableException      if quote is
     *                                                                expired,
     *                                                                invalid,
     *                                                                rejected or
     *                                                                not for this
     *                                                                booking
     * @throws lk.swiftdrop.parcel.common.ServiceUnavailableException if Pricing
     *                                                                Service is
     *                                                                down
     */
    PricingSnapshot acceptQuote(UUID quoteId, UUID parcelId, BookingTerms booking);

    /**
     * Asks Pricing for a quote of a booking that came without one (a merchant order): POST /internal/quotes. The
     * quote belongs to {@code booking.owner()}; the booking's cities are resolved to zones by Pricing.
     *
     * @return the id of the new quote, to be accepted with {@link #acceptQuote}
     * @throws lk.swiftdrop.parcel.common.UnprocessableException      if the booking cannot be priced (unknown zone,
     *                                                                no rate card for the route, weight over the
     *                                                                limit)
     * @throws lk.swiftdrop.parcel.common.ServiceUnavailableException if Pricing Service is down
     */
    UUID createQuote(BookingTerms booking);
}
