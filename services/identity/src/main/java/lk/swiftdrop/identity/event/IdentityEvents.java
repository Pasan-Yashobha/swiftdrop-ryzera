package lk.swiftdrop.identity.event;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import lk.swiftdrop.identity.domain.Role;
import lk.swiftdrop.identity.domain.User;
import org.springframework.stereotype.Component;

/**
 * The user and security events Identity publishes for the audit service (it listens to {@code user.#}). Every method
 * must be called inside the transaction of the change it reports, see {@link OutboxService#enqueue}.
 *
 * <p>{@code aggregateId} is the id of the user concerned. {@code data} holds ids and codes only (no email, phone or
 * name). {@code userId} is the user concerned; {@code actorId} and {@code actorRole} appear when somebody else (an
 * admin) acted. The audit service takes the first of {@code actorId}, {@code userId} as the actor.
 */
@Component
public class IdentityEvents {

    public static final String USER_REGISTERED = "user.registered";
    public static final String USER_LOCKED = "user.locked";
    public static final String USER_UNLOCKED = "user.unlocked";
    public static final String USER_ROLE_CHANGED = "user.role_changed";
    public static final String USER_DELETED = "user.deleted";
    public static final String USER_PASSWORD_CHANGED = "user.password_changed";
    public static final String USER_PASSWORD_RESET = "user.password_reset";

    /** How a new account was created. */
    public static final String METHOD_PASSWORD = "PASSWORD";
    public static final String METHOD_GOOGLE = "GOOGLE";

    private final OutboxService outbox;

    public IdentityEvents(OutboxService outbox) {
        this.outbox = outbox;
    }

    /** {@code data}: userId, role, method ({@link #METHOD_PASSWORD} or {@link #METHOD_GOOGLE}). */
    public void userRegistered(User user, String method) {
        Map<String, Object> data = data(user.getId());
        data.put("role", user.getRole().name());
        data.put("method", method);
        outbox.enqueue(USER_REGISTERED, user.getId().toString(), data);
    }

    /** The account was locked after too many failed sign-ins. {@code data}: userId, failedAttempts, lockedUntil. */
    public void userLocked(User user) {
        Map<String, Object> data = data(user.getId());
        data.put("failedAttempts", user.getFailedAttempts());
        if (user.getLockedUntil() != null) {
            data.put("lockedUntil", user.getLockedUntil().toString());
        }
        outbox.enqueue(USER_LOCKED, user.getId().toString(), data);
    }

    /** An admin unlocked the account. {@code data}: userId, actorId, actorRole. */
    public void userUnlocked(UUID userId, UUID adminId) {
        outbox.enqueue(USER_UNLOCKED, userId.toString(), byAdmin(userId, adminId));
    }

    /** An admin changed the role. {@code data}: userId, actorId, actorRole, previousRole, newRole. */
    public void userRoleChanged(UUID userId, Role previousRole, Role newRole, UUID adminId) {
        Map<String, Object> data = byAdmin(userId, adminId);
        data.put("previousRole", previousRole.name());
        data.put("newRole", newRole.name());
        outbox.enqueue(USER_ROLE_CHANGED, userId.toString(), data);
    }

    /** An admin deleted the account. {@code data}: userId, actorId, actorRole. */
    public void userDeleted(UUID userId, UUID adminId) {
        outbox.enqueue(USER_DELETED, userId.toString(), byAdmin(userId, adminId));
    }

    /** A signed-in user changed their own password. {@code data}: userId. */
    public void passwordChanged(UUID userId) {
        outbox.enqueue(USER_PASSWORD_CHANGED, userId.toString(), data(userId));
    }

    /** A user set a new password with a reset link. {@code data}: userId. */
    public void passwordReset(UUID userId) {
        outbox.enqueue(USER_PASSWORD_RESET, userId.toString(), data(userId));
    }

    private static Map<String, Object> data(UUID userId) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("userId", userId.toString());
        return data;
    }

    private static Map<String, Object> byAdmin(UUID userId, UUID adminId) {
        Map<String, Object> data = data(userId);
        data.put("actorId", adminId.toString());
        data.put("actorRole", Role.ADMIN.name());
        return data;
    }
}
