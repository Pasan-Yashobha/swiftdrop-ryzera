package lk.swiftdrop.dispatch.domain;

public enum AssignmentStatus {
    ACTIVE,
    REASSIGNED,
    CANCELLED,
    /** The courier's part is over: the parcel was delivered, returned or the attempt failed. */
    COMPLETED
}
