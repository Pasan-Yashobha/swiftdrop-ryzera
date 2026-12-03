package lk.swiftdrop.parcel.pricing;

import java.math.BigDecimal;
import lk.swiftdrop.parcel.parcel.DeliveryType;
import lk.swiftdrop.parcel.parcel.ParcelSize;

/**
 * What a booking is for, as Pricing needs it to price a quote or to check one: a quote is only good for the person
 * who asked for it and for the weight, size and delivery type it was priced for.
 *
 * @param owner         who the quote belongs to: the customer's user id, or the merchant's id for a quote Parcel asks
 *                      for itself; null when it cannot be known (a merchant booking that brings its own quote)
 * @param pickupCity    the pickup city, which Pricing resolves to a zone when it prices the booking
 * @param dropoffCity   the drop-off city
 * @param weightKg      the booked weight
 * @param size          the booked size
 * @param deliveryType  the booked delivery type
 */
public record BookingTerms(String owner, String pickupCity, String dropoffCity, BigDecimal weightKg,
                           ParcelSize size, DeliveryType deliveryType) {

    /** The same booking without an owner, for a quote whose owner Parcel cannot verify. */
    public BookingTerms withoutOwner() {
        return new BookingTerms(null, pickupCity, dropoffCity, weightKg, size, deliveryType);
    }
}
