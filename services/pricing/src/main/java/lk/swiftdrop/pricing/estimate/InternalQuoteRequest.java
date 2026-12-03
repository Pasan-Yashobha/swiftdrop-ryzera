package lk.swiftdrop.pricing.estimate;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/**
 * A quote asked for by another service on behalf of a booking that has none (the Parcel service for a merchant
 * order). The zones are given by code ({@code COLOMBO}) or by name ({@code Colombo}, the booking's city);
 * {@code requestedBy} owns the quote and is the one it can be accepted for. Weight limits are those of the estimate.
 */
public record InternalQuoteRequest(
        @NotBlank @Size(max = 100) String originZone,
        @NotBlank @Size(max = 100) String destinationZone,
        @NotNull @DecimalMin(value = "0", inclusive = false) @DecimalMax("20")
        @Digits(integer = 2, fraction = 3) BigDecimal weightKg,
        @NotNull EstimateRequest.SizeClass sizeClass,
        @NotNull EstimateRequest.DeliveryType deliveryType,
        @NotBlank @Size(max = 255) String requestedBy) {
}
