package lk.swiftdrop.identity.service;

/**
 * A Google sign-in that must not go ahead. The browser is in the middle of a redirect, so the controller turns the
 * reason into a short error code on the app's login page instead of a JSON error. The message is for the log only and
 * never contains an email address or a token.
 */
public class GoogleSignInException extends RuntimeException {

    public enum Reason {
        /** Google did not confirm that the person owns the email address. */
        UNVERIFIED,
        /** The account exists but may not sign in with Google (administrators, or linked to another Google account). */
        BLOCKED,
        /** Anything else: no email in the answer, and so on. */
        FAILED
    }

    private final Reason reason;

    public GoogleSignInException(Reason reason, String message) {
        super(message);
        this.reason = reason;
    }

    public Reason reason() {
        return reason;
    }
}
