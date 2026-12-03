package lk.swiftdrop.dispatch.service;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import lk.swiftdrop.dispatch.common.ApiException;
import lk.swiftdrop.dispatch.common.ErrorCode;
import lk.swiftdrop.dispatch.common.UnauthorizedException;
import lk.swiftdrop.dispatch.config.AppProperties;
import lk.swiftdrop.dispatch.dto.StreamTicketResponse;
import org.springframework.stereotype.Service;

/**
 * Single-use, short-lived tickets that let a browser open the live stream. EventSource cannot send an Authorization
 * header, so a signed-in DISPATCHER or ADMIN first asks for a ticket with the normal bearer token and then opens
 * {@code /stream?ticket=...}. A ticket works once and only until it expires.
 */
@Service
public class StreamTicketService {

    private static final int TICKET_BYTES = 32;
    private static final int MAX_TICKET_LENGTH = 128;
    private static final int MAX_OUTSTANDING_TICKETS = 1000;

    private record Ticket(UUID userId, Instant expiresAt) {
    }

    private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final Clock clock;
    private final Duration ttl;

    public StreamTicketService(Clock clock, AppProperties properties) {
        this.clock = clock;
        int seconds = properties.dispatch() != null ? properties.dispatch().streamTicketTtlSeconds() : 60;
        this.ttl = Duration.ofSeconds(seconds);
    }

    public StreamTicketResponse issue(UUID userId) {
        Instant now = clock.instant();
        tickets.values().removeIf(ticket -> !now.isBefore(ticket.expiresAt()));
        if (tickets.size() >= MAX_OUTSTANDING_TICKETS) {
            throw new ApiException(ErrorCode.RATE_LIMITED, "Too many stream tickets are outstanding. Try again shortly");
        }

        byte[] bytes = new byte[TICKET_BYTES];
        random.nextBytes(bytes);
        String ticket = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        tickets.put(ticket, new Ticket(userId, now.plus(ttl)));
        return new StreamTicketResponse(ticket, ttl.toSeconds());
    }

    /**
     * Uses up a ticket.
     *
     * @return the user the ticket was issued to
     * @throws UnauthorizedException when the ticket is missing, unknown, expired or already used
     */
    public UUID redeem(String ticket) {
        if (ticket == null || ticket.isBlank() || ticket.length() > MAX_TICKET_LENGTH) {
            throw invalid();
        }
        Ticket found = tickets.remove(ticket);
        if (found == null || !clock.instant().isBefore(found.expiresAt())) {
            throw invalid();
        }
        return found.userId();
    }

    private static UnauthorizedException invalid() {
        return new UnauthorizedException("The stream ticket is invalid, expired or already used");
    }
}
