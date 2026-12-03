package lk.swiftdrop.dispatch.service;

import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import lk.swiftdrop.dispatch.common.ApiException;
import lk.swiftdrop.dispatch.common.ErrorCode;
import lk.swiftdrop.dispatch.common.UnauthorizedException;
import lk.swiftdrop.dispatch.dto.StreamTicketResponse;
import lk.swiftdrop.dispatch.testsupport.MutableClock;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class StreamTicketServiceTest {

    private final UUID user = UUID.randomUUID();

    private MutableClock clock;
    private StreamTicketService service;

    @BeforeEach
    void setUp() {
        clock = new MutableClock(Instant.parse("2026-12-01T10:00:00Z"));
        service = new StreamTicketService(clock, TestProperties.dispatchDefaults());
    }

    @Test
    @DisplayName("A ticket is an opaque random string with a 60 second lifetime")
    void issuesAnOpaqueTicket() {
        StreamTicketResponse response = service.issue(user);

        assertThat(response.expiresInSeconds()).isEqualTo(60);
        assertThat(response.ticket()).matches("[A-Za-z0-9_-]{43}");
        assertThat(response.ticket()).doesNotContain(user.toString());
    }

    @Test
    @DisplayName("Tickets are unique")
    void ticketsAreUnique() {
        Set<String> tickets = new HashSet<>();
        for (int i = 0; i < 200; i++) {
            tickets.add(service.issue(user).ticket());
        }

        assertThat(tickets).hasSize(200);
    }

    @Test
    @DisplayName("A ticket works exactly once and gives back the user it was issued to")
    void ticketIsSingleUse() {
        String ticket = service.issue(user).ticket();

        assertThat(service.redeem(ticket)).isEqualTo(user);
        assertThatThrownBy(() -> service.redeem(ticket)).isInstanceOf(UnauthorizedException.class);
    }

    @Test
    @DisplayName("A ticket works until it expires")
    void ticketExpires() {
        String stillValid = service.issue(user).ticket();
        String expired = service.issue(user).ticket();

        clock.advance(Duration.ofSeconds(59));
        assertThat(service.redeem(stillValid)).isEqualTo(user);

        clock.advance(Duration.ofSeconds(1));
        assertThatThrownBy(() -> service.redeem(expired)).isInstanceOf(UnauthorizedException.class)
                .hasMessageContaining("expired");
    }

    @Test
    @DisplayName("Missing, blank, unknown and oversized tickets are all 401")
    void invalidTicketsAreUnauthorized() {
        service.issue(user);

        for (String ticket : new String[] {null, "", "   ", "unknown", "x".repeat(500)}) {
            assertThatThrownBy(() -> service.redeem(ticket)).as("ticket '%s'", ticket)
                    .isInstanceOfSatisfying(UnauthorizedException.class,
                            ex -> assertThat(ex.status().value()).isEqualTo(401));
        }
    }

    @Test
    @DisplayName("Expired tickets are dropped when a new one is issued, and the number of open tickets is capped")
    void outstandingTicketsAreCapped() {
        for (int i = 0; i < 1000; i++) {
            service.issue(user);
        }
        assertThatThrownBy(() -> service.issue(user)).isInstanceOfSatisfying(ApiException.class,
                ex -> assertThat(ex.code()).isEqualTo(ErrorCode.RATE_LIMITED));

        clock.advance(Duration.ofSeconds(61));
        assertThat(service.issue(user).ticket()).isNotBlank();
    }
}
