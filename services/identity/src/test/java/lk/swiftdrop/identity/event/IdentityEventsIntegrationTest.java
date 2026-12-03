package lk.swiftdrop.identity.event;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.StreamSupport;
import lk.swiftdrop.identity.domain.PasswordResetToken;
import lk.swiftdrop.identity.domain.Role;
import lk.swiftdrop.identity.domain.User;
import lk.swiftdrop.identity.dto.ChangePasswordRequest;
import lk.swiftdrop.identity.dto.ChangeRoleRequest;
import lk.swiftdrop.identity.dto.GoogleUserInfo;
import lk.swiftdrop.identity.dto.LoginRequest;
import lk.swiftdrop.identity.dto.ResetPasswordRequest;
import lk.swiftdrop.identity.dto.SignupRequest;
import lk.swiftdrop.identity.repository.PasswordResetTokenRepository;
import lk.swiftdrop.identity.repository.UserRepository;
import lk.swiftdrop.identity.security.JwtService;
import lk.swiftdrop.identity.security.PasswordService;
import lk.swiftdrop.identity.security.TokenUtils;
import lk.swiftdrop.identity.service.AuthService;
import lk.swiftdrop.identity.testsupport.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.transaction.IllegalTransactionStateException;

/** The user and security events written to the outbox (what the audit service listens to as user.#). */
class IdentityEventsIntegrationTest extends AbstractIntegrationTest {

    /** envelope.schema.json: eventType pattern. */
    private static final Pattern EVENT_TYPE = Pattern.compile("^[a-z]+(\\.[a-z_]+)+$");

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private OutboxRepository outboxRepository;

    @Autowired
    private OutboxService outboxService;

    @Autowired
    private OutboxCleanup outboxCleanup;

    @Autowired
    private PasswordService passwordService;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private AuthService authService;

    @Autowired
    private PasswordResetTokenRepository resetTokens;

    @Test
    void signUpPublishesUserRegisteredWithIdsOnly() throws Exception {
        String session = mockMvc.perform(post("/api/v1/auth/signup")
                        .header("X-Correlation-Id", "corr-signup-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(new SignupRequest("Kamal Perera", "kamal@example.com", "+94771234567",
                                "Password123!", "MERCHANT"))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String userId = objectMapper.readTree(session).path("user").path("id").asText();

        JsonNode event = onlyEvent("user.registered");
        assertEnvelope(event);
        assertThat(event.path("correlationId").asText()).isEqualTo("corr-signup-1");
        assertThat(event.path("aggregateId").asText()).isEqualTo(userId);
        assertThat(event.path("data").path("userId").asText()).isEqualTo(userId);
        assertThat(event.path("data").path("role").asText()).isEqualTo("MERCHANT");
        assertThat(event.path("data").path("method").asText()).isEqualTo("PASSWORD");
        // ids only: no email, phone number or name
        assertThat(event.toString()).doesNotContain("kamal", "example.com", "94771234567", "Perera");
    }

    @Test
    void requestsThatAreRefusedPublishNothing() throws Exception {
        SignupRequest first = new SignupRequest("Kamal Perera", "kamal@example.com", null, "Password123!", null);
        mockMvc.perform(post("/api/v1/auth/signup").contentType(MediaType.APPLICATION_JSON).content(json(first)))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/v1/auth/signup").contentType(MediaType.APPLICATION_JSON).content(json(first)))
                .andExpect(status().isConflict());
        SignupRequest admin = new SignupRequest("Mallory", "mallory@example.com", null, "Password123!", "ADMIN");
        mockMvc.perform(post("/api/v1/auth/signup").contentType(MediaType.APPLICATION_JSON).content(json(admin)))
                .andExpect(status().isBadRequest());

        assertThat(outboxRepository.findAll()).hasSize(1);
    }

    @Test
    void googleSignUpPublishesUserRegisteredOnlyTheFirstTime() throws Exception {
        GoogleUserInfo google = new GoogleUserInfo("google-sub-9", "gina@example.com", "Gina Fernando", null, true);

        authService.handleGoogleLogin(google, Role.MERCHANT);
        authService.handleGoogleLogin(google, Role.MERCHANT);

        JsonNode event = onlyEvent("user.registered");
        assertEnvelope(event);
        assertThat(event.path("data").path("role").asText()).isEqualTo("MERCHANT");
        assertThat(event.path("data").path("method").asText()).isEqualTo("GOOGLE");
        assertThat(event.toString()).doesNotContain("gina", "example.com", "Fernando", "google-sub-9");
    }

    @Test
    void lockingTheAccountPublishesUserLockedOnce() throws Exception {
        User user = userRepository.save(User.register("Saman Silva", "saman@example.com", null,
                passwordService.hash("ValidPassword123!"), Role.CUSTOMER, Instant.now()));
        LoginRequest wrong = new LoginRequest("saman@example.com", "WrongPassword!");

        for (int attempt = 1; attempt <= 4; attempt++) {
            mockMvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(json(wrong)))
                    .andExpect(status().isUnauthorized());
        }
        assertThat(events("user.locked")).isEmpty();

        mockMvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(json(wrong)))
                .andExpect(status().isTooManyRequests());
        // the locked account is answered without another event
        mockMvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(json(wrong)))
                .andExpect(status().isTooManyRequests());

        JsonNode event = onlyEvent("user.locked");
        assertEnvelope(event);
        assertThat(event.path("aggregateId").asText()).isEqualTo(user.getId().toString());
        assertThat(event.path("data").path("userId").asText()).isEqualTo(user.getId().toString());
        assertThat(event.path("data").path("failedAttempts").asInt()).isEqualTo(5);
        assertThat(Instant.parse(event.path("data").path("lockedUntil").asText())).isAfter(Instant.now());
        assertThat(event.toString()).doesNotContain("saman", "example.com");
    }

    @Test
    void adminActionsPublishEventsNamingTheAdminAsTheActor() throws Exception {
        String hash = passwordService.hash("Pass12345!");
        User admin = userRepository.save(User.register("Admin One", "admin1@example.com", null, hash, Role.ADMIN, Instant.now()));
        User customer = userRepository.save(User.register("Customer", "customer@example.com", null, hash, Role.CUSTOMER, Instant.now()));
        String bearer = "Bearer " + jwtService.generateAccessToken(admin, UUID.randomUUID());

        mockMvc.perform(put("/api/v1/admin/users/" + customer.getId() + "/role")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(new ChangeRoleRequest(Role.COURIER))))
                .andExpect(status().isOk());
        // setting the role it already has changes nothing, so nothing is published
        mockMvc.perform(put("/api/v1/admin/users/" + customer.getId() + "/role")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(new ChangeRoleRequest(Role.COURIER))))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/v1/admin/users/" + customer.getId() + "/unlock")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/admin/users/" + customer.getId())
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isNoContent());

        JsonNode roleChanged = onlyEvent("user.role_changed");
        assertEnvelope(roleChanged);
        assertThat(roleChanged.path("data").path("previousRole").asText()).isEqualTo("CUSTOMER");
        assertThat(roleChanged.path("data").path("newRole").asText()).isEqualTo("COURIER");
        assertConcernsCustomerDoneByAdmin(roleChanged, customer, admin);
        assertConcernsCustomerDoneByAdmin(onlyEvent("user.unlocked"), customer, admin);
        assertConcernsCustomerDoneByAdmin(onlyEvent("user.deleted"), customer, admin);
        assertThat(outboxRepository.findAll()).hasSize(3);
        assertThat(outboxRepository.findAll()).extracting(OutboxEvent::getPayload)
                .noneMatch(payload -> payload.contains("example.com"));
    }

    @Test
    void refusedAdminActionsPublishNothing() throws Exception {
        String hash = passwordService.hash("Pass12345!");
        User admin = userRepository.save(User.register("Admin One", "admin1@example.com", null, hash, Role.ADMIN, Instant.now()));
        String bearer = "Bearer " + jwtService.generateAccessToken(admin, UUID.randomUUID());

        mockMvc.perform(put("/api/v1/admin/users/" + admin.getId() + "/role")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(new ChangeRoleRequest(Role.CUSTOMER))))
                .andExpect(status().isConflict());
        mockMvc.perform(delete("/api/v1/admin/users/" + admin.getId())
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isConflict());

        assertThat(outboxRepository.findAll()).isEmpty();
    }

    @Test
    void changingThePasswordPublishesUserPasswordChanged() throws Exception {
        User user = userRepository.save(User.register("Anura Bandara", "anura@example.com", null,
                passwordService.hash("OldPassword123!"), Role.CUSTOMER, Instant.now()));
        String bearer = "Bearer " + jwtService.generateAccessToken(user, UUID.randomUUID());

        mockMvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(new ChangePasswordRequest("WrongCurrentPw!", "NewPassword123!"))))
                .andExpect(status().isUnauthorized());
        assertThat(outboxRepository.findAll()).isEmpty();

        mockMvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(new ChangePasswordRequest("OldPassword123!", "NewPassword123!"))))
                .andExpect(status().isOk());

        JsonNode event = onlyEvent("user.password_changed");
        assertEnvelope(event);
        assertThat(event.path("aggregateId").asText()).isEqualTo(user.getId().toString());
        assertThat(event.path("data").path("userId").asText()).isEqualTo(user.getId().toString());
        assertThat(event.toString()).doesNotContain("Password123", "anura");
    }

    @Test
    void resettingThePasswordPublishesUserPasswordReset() throws Exception {
        User user = userRepository.save(User.register("Nimal Silva", "nimal@example.com", null,
                passwordService.hash("OldPassword123!"), Role.CUSTOMER, Instant.now()));
        String rawToken = TokenUtils.generateRawRefreshToken();
        Instant now = Instant.now();
        resetTokens.save(PasswordResetToken.create(user.getId(), TokenUtils.hash(rawToken), now.plusSeconds(900), now));

        mockMvc.perform(post("/api/v1/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(new ResetPasswordRequest(rawToken, "NewPassword123!"))))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(new ResetPasswordRequest(rawToken, "NewPassword123!"))))
                .andExpect(status().isBadRequest());

        JsonNode event = onlyEvent("user.password_reset");
        assertEnvelope(event);
        assertThat(event.path("data").path("userId").asText()).isEqualTo(user.getId().toString());
        assertThat(event.toString()).doesNotContain(rawToken, "nimal");
    }

    @Test
    void outboxNeedsAnActiveTransaction() {
        assertThatThrownBy(() -> outboxService.enqueue("user.registered", "u-1", Map.of()))
                .isInstanceOf(IllegalTransactionStateException.class);
        assertThat(outboxRepository.findAll()).isEmpty();
    }

    @Test
    void cleanupDeletesOnlyEventsPublishedMoreThanAWeekAgo() {
        Instant now = Instant.now();
        OutboxEvent oldPublished = outboxRepository.save(event("old-published", now.minus(Duration.ofDays(30))));
        oldPublished.markPublished(now.minus(Duration.ofDays(8)));
        outboxRepository.save(oldPublished);
        OutboxEvent recentPublished = outboxRepository.save(event("recent-published", now.minus(Duration.ofDays(2))));
        recentPublished.markPublished(now.minus(Duration.ofDays(1)));
        outboxRepository.save(recentPublished);
        outboxRepository.save(event("never-published", now.minus(Duration.ofDays(30))));

        outboxCleanup.purge();

        assertThat(outboxRepository.findAll()).extracting(OutboxEvent::getAggregateId)
                .containsExactlyInAnyOrder("recent-published", "never-published");
    }

    private static OutboxEvent event(String aggregateId, Instant createdAt) {
        return new OutboxEvent(UUID.randomUUID(), UUID.randomUUID().toString(), "user.registered", aggregateId, "{}",
                createdAt);
    }

    private void assertConcernsCustomerDoneByAdmin(JsonNode event, User customer, User admin) {
        assertEnvelope(event);
        assertThat(event.path("aggregateId").asText()).isEqualTo(customer.getId().toString());
        assertThat(event.path("data").path("userId").asText()).isEqualTo(customer.getId().toString());
        assertThat(event.path("data").path("actorId").asText()).isEqualTo(admin.getId().toString());
        assertThat(event.path("data").path("actorRole").asText()).isEqualTo("ADMIN");
    }

    /** The envelope of docs/events/envelope.schema.json: exactly these fields, all mandatory. */
    private static void assertEnvelope(JsonNode event) {
        assertThat(StreamSupport.stream(((Iterable<String>) event::fieldNames).spliterator(), false).toList())
                .containsExactlyInAnyOrder("eventId", "eventType", "version", "occurredAt", "producer",
                        "correlationId", "aggregateId", "data");
        assertThat(UUID.fromString(event.path("eventId").asText())).isNotNull();
        assertThat(event.path("eventType").asText()).matches(EVENT_TYPE);
        assertThat(event.path("version").asInt()).isEqualTo(1);
        assertThat(Instant.parse(event.path("occurredAt").asText())).isBeforeOrEqualTo(Instant.now());
        assertThat(event.path("producer").asText()).isEqualTo("identity-service");
        assertThat(event.path("correlationId").asText()).isNotBlank().hasSizeLessThanOrEqualTo(64);
        assertThat(event.path("aggregateId").asText()).isNotBlank();
        assertThat(event.path("data").isObject()).isTrue();
    }

    private JsonNode onlyEvent(String eventType) {
        List<JsonNode> found = events(eventType);
        assertThat(found).as("published %s events", eventType).hasSize(1);
        return found.get(0);
    }

    private List<JsonNode> events(String eventType) {
        return outboxRepository.findAll().stream()
                .filter(event -> event.getEventType().equals(eventType))
                .sorted(Comparator.comparing(OutboxEvent::getCreatedAt))
                .map(event -> {
                    try {
                        return objectMapper.readTree(event.getPayload());
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                })
                .toList();
    }
}
