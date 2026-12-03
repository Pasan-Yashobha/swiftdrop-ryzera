package lk.swiftdrop.dispatch.common;

/** A service Dispatch depends on answered with something Dispatch cannot use (HTTP 502). */
public class BadGatewayException extends ApiException {
    public BadGatewayException(String message) {
        super(ErrorCode.BAD_GATEWAY, message);
    }
}
