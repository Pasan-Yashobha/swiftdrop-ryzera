package lk.swiftdrop.parcel.parcel.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lk.swiftdrop.parcel.parcel.ParcelStatus;

/**
 * Body of {@code PATCH /internal/parcels/{parcelId}/status}. The Courier service sends its own updates (picked up,
 * delivered, ...) without a {@code source}. The Dispatch service writes its assignment decision back with
 * {@code status=ASSIGNED}, {@code courierId} (the assigned courier) and {@code source=DISPATCH}: that is also how it
 * moves a parcel to another courier.
 */
public record CourierStatusUpdateRequest(
        @NotBlank @Size(max = 64) String courierId,
        @NotNull ParcelStatus status,
        @Size(max = 120) String recipientName,
        @Size(max = 255) String photoObjectKey,
        @Size(max = 10) String otp,
        @Size(max = 500) String failureReason,
        @Size(max = 500) String note,
        @Size(max = 32) String source) {

    public static final String SOURCE_DISPATCH = "DISPATCH";

    /** An update by the courier itself, which has no {@code source}. */
    public CourierStatusUpdateRequest(String courierId, ParcelStatus status, String recipientName,
            String photoObjectKey, String otp, String failureReason, String note) {
        this(courierId, status, recipientName, photoObjectKey, otp, failureReason, note, null);
    }

    /** True when the Dispatch service is the one that changes the parcel. */
    public boolean byDispatch() {
        return SOURCE_DISPATCH.equalsIgnoreCase(source);
    }
}
