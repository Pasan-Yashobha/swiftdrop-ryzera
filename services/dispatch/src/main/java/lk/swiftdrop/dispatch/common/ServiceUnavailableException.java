package lk.swiftdrop.dispatch.common;

/** A service Dispatch depends on cannot be reached or failed (HTTP 503). */
public class ServiceUnavailableException extends ApiException {
    public ServiceUnavailableException(String message) {
        super(ErrorCode.SERVICE_UNAVAILABLE, message);
    }
}
