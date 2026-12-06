package lk.swiftdrop.identity.controller;

import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.function.Function;
import lk.swiftdrop.identity.domain.RefreshToken;
import lk.swiftdrop.identity.domain.Role;
import lk.swiftdrop.identity.domain.User;
import lk.swiftdrop.identity.dto.GoogleUserInfo;
import lk.swiftdrop.identity.repository.RefreshTokenRepository;
import lk.swiftdrop.identity.repository.UserRepository;
import lk.swiftdrop.identity.security.GoogleOAuthClient;
import lk.swiftdrop.identity.security.PasswordService;
import lk.swiftdrop.identity.service.AuthService;
import lk.swiftdrop.identity.service.GoogleSignInException;
import lk.swiftdrop.identity.testsupport.AbstractIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Google sign-in with Google configured (application-test.yml) and COOKIE_SECURE off; Google itself is faked. */
@Import(OAuthEndpointTest.TestOAuthClientConfig.class)
@ExtendWith(OutputCaptureExtension.class)
class OAuthEndpointTest extends AbstractIntegrationTest {

    private static final String CUSTOMER_APP = "http://localhost:4200";
    private static final String MERCHANT_APP = "http://localhost:4201";
    private static final String STATE = "test-state-value";

    @TestConfiguration
    public static class TestOAuthClientConfig {
        @Bean
        @Primary
        public TestOAuthClient testGoogleOAuthClient() {
            return new TestOAuthClient();
        }
    }

    public static class TestOAuthClient implements GoogleOAuthClient {
        private Function<String, GoogleUserInfo> handler = code -> {
            throw new IllegalStateException("No fake Google answer set");
        };

        public void setHandler(Function<String, GoogleUserInfo> handler) {
            this.handler = handler;
        }

        @Override
        public GoogleUserInfo exchangeCode(String code) {
            return handler.apply(code);
        }
    }

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private AuthService authService;

    @Autowired
    private PasswordService passwordService;

    @Autowired
    private OAuthController controller;

    @Autowired
    private TestOAuthClient googleOAuthClient;

    @BeforeEach
    void resetFakeGoogle() {
        googleOAuthClient.setHandler(code -> {
            throw new IllegalStateException("No fake Google answer set");
        });
    }

    // ---------------------------------------------------------------- providers and start

    @Test
    void providersSaysGoogleIsOnAndRevealsNoConfiguration() throws Exception {
        mockMvc.perform(get("/api/v1/auth/providers"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.google").value(true))
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(content().string(not(containsString("test-google-client"))));
    }

    @Test
    void startRedirectsToGoogleWithARandomStateInAShortLivedCookie() throws Exception {
        MockHttpServletResponse response = mockMvc.perform(get("/api/v1/auth/google"))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", startsWith("https://accounts.google.com/o/oauth2/v2/auth")))
                .andExpect(header().string("Location", containsString("client_id=test-google-client-id")))
                .andExpect(header().string("Location", containsString("response_type=code")))
                .andExpect(header().string("Location", containsString("scope=openid%20email%20profile")))
                .andExpect(header().string("Location", not(containsString("test-google-client-secret"))))
                .andExpect(cookie().httpOnly(OAuthController.OAUTH_STATE_COOKIE, true))
                .andExpect(cookie().secure(OAuthController.OAUTH_STATE_COOKIE, false))
                .andExpect(cookie().path(OAuthController.OAUTH_STATE_COOKIE, "/api/v1/auth"))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_STATE_COOKIE, 600))
                .andExpect(cookie().value(OAuthController.OAUTH_APP_COOKIE, "customer"))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_ROLE_COOKIE, 0))
                .andReturn().getResponse();

        String state = response.getCookie(OAuthController.OAUTH_STATE_COOKIE).getValue();
        assertThat(state).hasSizeGreaterThanOrEqualTo(22); // 48 random bytes, base64url: far above 128 bits
        assertThat(response.getHeader("Location")).contains("state=" + state);
        String stateHeader = response.getHeaders("Set-Cookie").stream()
                .filter(c -> c.startsWith(OAuthController.OAUTH_STATE_COOKIE + "="))
                .findFirst().orElseThrow();
        assertThat(stateHeader).contains("SameSite=Lax").contains("HttpOnly").doesNotContain("Secure");

        String second = mockMvc.perform(get("/api/v1/auth/google")).andReturn().getResponse()
                .getCookie(OAuthController.OAUTH_STATE_COOKIE).getValue();
        assertThat(second).isNotEqualTo(state);
    }

    @Test
    void startRemembersTheMerchantPortalAndASelfRegisterableRole() throws Exception {
        mockMvc.perform(get("/api/v1/auth/google").param("app", "merchant").param("role", "MERCHANT"))
                .andExpect(status().isFound())
                .andExpect(cookie().value(OAuthController.OAUTH_APP_COOKIE, "merchant"))
                .andExpect(cookie().value(OAuthController.OAUTH_ROLE_COOKIE, "MERCHANT"))
                .andExpect(cookie().httpOnly(OAuthController.OAUTH_ROLE_COOKIE, true));
    }

    @Test
    void startIgnoresAnAdminRoleAndAnUnknownApp() throws Exception {
        mockMvc.perform(get("/api/v1/auth/google").param("role", "ADMIN").param("app", "https://evil.example"))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", startsWith("https://accounts.google.com/")))
                .andExpect(cookie().value(OAuthController.OAUTH_APP_COOKIE, "customer"))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_ROLE_COOKIE, 0));
    }

    // ---------------------------------------------------------------- failure branches

    @Test
    void cancellingAtGoogleSendsThePersonBackToTheRightApp() throws Exception {
        mockMvc.perform(get("/api/v1/auth/google/callback").param("error", "access_denied"))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_denied"))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_STATE_COOKIE, 0));

        mockMvc.perform(get("/api/v1/auth/google/callback").param("error", "access_denied")
                        .cookie(new Cookie(OAuthController.OAUTH_APP_COOKIE, "merchant")))
                .andExpect(header().string("Location", MERCHANT_APP + "/login?error=google_denied"));
    }

    @Test
    void anotherErrorFromGoogleIsAFailure() throws Exception {
        mockMvc.perform(get("/api/v1/auth/google/callback").param("error", "server_error"))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_failed"));
    }

    @Test
    void aStateThatDoesNotMatchIsRefused(CapturedOutput output) throws Exception {
        googleOAuthClient.setHandler(code -> verified("g-1", "state@example.com"));
        mockMvc.perform(get("/api/v1/auth/google/callback")
                        .param("code", "any-code")
                        .param("state", "attacker-state")
                        .cookie(new Cookie(OAuthController.OAUTH_STATE_COOKIE, "victim-state")))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_failed"))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_STATE_COOKIE, 0))
                .andExpect(cookie().doesNotExist(AuthController.REFRESH_COOKIE_NAME));

        assertThat(userRepository.findByEmailAndDeletedAtIsNull("state@example.com")).isEmpty();
        assertThat(output).contains("state is missing or does not match").doesNotContain("attacker-state");
    }

    @Test
    void aMissingStateCookieOrStateParameterIsRefused() throws Exception {
        mockMvc.perform(get("/api/v1/auth/google/callback").param("code", "any-code").param("state", STATE))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_failed"));
        mockMvc.perform(get("/api/v1/auth/google/callback").param("code", "any-code")
                        .cookie(new Cookie(OAuthController.OAUTH_STATE_COOKIE, STATE)))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_failed"));
    }

    @Test
    void aMissingCodeIsAFailure() throws Exception {
        mockMvc.perform(callback(null))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_failed"));
    }

    @Test
    void aFailedCodeExchangeIsAFailureWithoutDetailsInTheUrl() throws Exception {
        googleOAuthClient.setHandler(code -> {
            throw new IllegalStateException("Google token endpoint unavailable");
        });
        mockMvc.perform(callback("bad-code"))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_failed"))
                .andExpect(cookie().doesNotExist(AuthController.REFRESH_COOKIE_NAME));
    }

    @Test
    void anUnverifiedGoogleEmailCreatesNoAccount() throws Exception {
        googleOAuthClient.setHandler(code -> new GoogleUserInfo("g-123", "unverified@example.com", "Test Name", null, false));

        mockMvc.perform(callback("unverified-code"))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_unverified"))
                .andExpect(cookie().doesNotExist(AuthController.REFRESH_COOKIE_NAME));

        assertThat(userRepository.findByEmailAndDeletedAtIsNull("unverified@example.com")).isEmpty();
    }

    @Test
    void anUnverifiedGoogleEmailNeverLinksAnExistingAccount() throws Exception {
        User existing = userRepository.saveAndFlush(User.register("Owner", "owner@example.com", null,
                passwordService.hash("OwnerPassword1!"), Role.CUSTOMER, Instant.now()));
        googleOAuthClient.setHandler(code -> new GoogleUserInfo("g-attacker", "owner@example.com", "Owner", null, false));

        mockMvc.perform(callback("code"))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_unverified"));

        User reloaded = userRepository.findById(existing.getId()).orElseThrow();
        assertThat(reloaded.getGoogleId()).isNull();
        assertThat(reloaded.getPasswordHash()).isNotNull();
    }

    @Test
    void aGoogleAnswerWithoutAnEmailIsAFailure() throws Exception {
        googleOAuthClient.setHandler(code -> new GoogleUserInfo("g-1", " ", "No Email", null, true));
        mockMvc.perform(callback("code"))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_failed"));
    }

    // ---------------------------------------------------------------- success

    @Test
    void aNewPersonGetsACustomerAccountAndLandsOnTheCallbackPage() throws Exception {
        googleOAuthClient.setHandler(code -> new GoogleUserInfo("google-sub-456", "Fresh@Example.com", "Fresh User",
                "https://avatar.example/p.png", true));

        MockHttpServletResponse response = mockMvc.perform(callback("new-code"))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", CUSTOMER_APP + "/auth/callback"))
                .andExpect(cookie().httpOnly(AuthController.REFRESH_COOKIE_NAME, true))
                .andExpect(cookie().secure(AuthController.REFRESH_COOKIE_NAME, false))
                .andExpect(cookie().path(AuthController.REFRESH_COOKIE_NAME, "/api/v1/auth"))
                .andExpect(cookie().maxAge(AuthController.REFRESH_COOKIE_NAME, 7 * 24 * 3600))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_STATE_COOKIE, 0))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_APP_COOKIE, 0))
                .andReturn().getResponse();
        assertThat(response.getHeader("Location")).doesNotContain("token").doesNotContain("fresh");

        User created = userRepository.findByEmailAndDeletedAtIsNull("fresh@example.com").orElseThrow();
        assertThat(created.getGoogleId()).isEqualTo("google-sub-456");
        assertThat(created.getFullName()).isEqualTo("Fresh User");
        assertThat(created.getAvatarUrl()).isEqualTo("https://avatar.example/p.png");
        assertThat(created.getPasswordHash()).isNull();
        assertThat(created.getRole()).isEqualTo(Role.CUSTOMER);

        // the app's landing page turns the cookie into a session
        String refresh = response.getCookie(AuthController.REFRESH_COOKIE_NAME).getValue();
        mockMvc.perform(post("/api/v1/auth/refresh").cookie(new Cookie(AuthController.REFRESH_COOKIE_NAME, refresh)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.email").value("fresh@example.com"))
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }

    @Test
    void aNewMerchantFromThePortalReturnsToThePortal() throws Exception {
        googleOAuthClient.setHandler(code -> verified("google-sub-merchant", "merchant.fresh@example.com"));

        mockMvc.perform(callback("merchant-code")
                        .cookie(new Cookie(OAuthController.OAUTH_APP_COOKIE, "merchant"))
                        .cookie(new Cookie(OAuthController.OAUTH_ROLE_COOKIE, "MERCHANT")))
                .andExpect(header().string("Location", MERCHANT_APP + "/auth/callback"))
                .andExpect(cookie().exists(AuthController.REFRESH_COOKIE_NAME))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_ROLE_COOKIE, 0));

        assertThat(userRepository.findByEmailAndDeletedAtIsNull("merchant.fresh@example.com").orElseThrow().getRole())
                .isEqualTo(Role.MERCHANT);
    }

    @Test
    void aNewCourierKeepsTheCourierRole() throws Exception {
        googleOAuthClient.setHandler(code -> verified("google-sub-courier", "courier.fresh@example.com"));

        mockMvc.perform(callback("courier-code").cookie(new Cookie(OAuthController.OAUTH_ROLE_COOKIE, "COURIER")))
                .andExpect(header().string("Location", CUSTOMER_APP + "/auth/callback"));

        assertThat(userRepository.findByEmailAndDeletedAtIsNull("courier.fresh@example.com").orElseThrow().getRole())
                .isEqualTo(Role.COURIER);
    }

    @Test
    void aForgedAdminRoleCookieGivesAnOrdinaryCustomer() throws Exception {
        googleOAuthClient.setHandler(code -> verified("google-sub-forged", "forged@example.com"));

        mockMvc.perform(callback("code").cookie(new Cookie(OAuthController.OAUTH_ROLE_COOKIE, "ADMIN")))
                .andExpect(header().string("Location", CUSTOMER_APP + "/auth/callback"));

        assertThat(userRepository.findByEmailAndDeletedAtIsNull("forged@example.com").orElseThrow().getRole())
                .isEqualTo(Role.CUSTOMER);
    }

    @Test
    void anExistingGoogleUserSignsInAndKeepsTheirRole() throws Exception {
        User existing = userRepository.saveAndFlush(User.registerGoogle("Existing User", "existing@example.com",
                "existing-google-sub", null, Role.COURIER, Instant.now()));
        googleOAuthClient.setHandler(code -> new GoogleUserInfo("existing-google-sub", "existing@example.com",
                "Existing User", "https://new-avatar.png", true));

        mockMvc.perform(callback("existing-code").cookie(new Cookie(OAuthController.OAUTH_ROLE_COOKIE, "MERCHANT")))
                .andExpect(header().string("Location", CUSTOMER_APP + "/auth/callback"))
                .andExpect(cookie().exists(AuthController.REFRESH_COOKIE_NAME));

        User refreshed = userRepository.findById(existing.getId()).orElseThrow();
        assertThat(refreshed.getAvatarUrl()).isEqualTo("https://new-avatar.png");
        assertThat(refreshed.getRole()).isEqualTo(Role.COURIER);
        assertThat(userRepository.count()).isEqualTo(1);
    }

    @Test
    void anExistingPasswordAccountIsLinkedAndItsPasswordAndSessionsAreRemoved() throws Exception {
        Instant now = Instant.now();
        User victim = userRepository.saveAndFlush(User.register("Victim Account", "victim@example.com", null,
                passwordService.hash("AttackerPassword123!"), Role.MERCHANT, now));
        RefreshToken oldSession = refreshTokenRepository.saveAndFlush(
                RefreshToken.createNewFamily(victim.getId(), "old-hash-val", now.plus(7, ChronoUnit.DAYS), now));
        googleOAuthClient.setHandler(code -> new GoogleUserInfo("legit-google-sub-789", "victim@example.com",
                "Victim Account", "https://google.example/photo.png", true));

        mockMvc.perform(callback("hijack-code").cookie(new Cookie(OAuthController.OAUTH_APP_COOKIE, "merchant")))
                .andExpect(header().string("Location", MERCHANT_APP + "/auth/callback"))
                .andExpect(cookie().exists(AuthController.REFRESH_COOKIE_NAME));

        User updated = userRepository.findById(victim.getId()).orElseThrow();
        assertThat(updated.getGoogleId()).isEqualTo("legit-google-sub-789");
        assertThat(updated.getPasswordHash()).isNull();
        assertThat(updated.getRole()).isEqualTo(Role.MERCHANT);
        assertThat(refreshTokenRepository.findById(oldSession.getId()).orElseThrow().isRevoked()).isTrue();
    }

    // ---------------------------------------------------------------- blocked accounts

    @Test
    void anAdministratorCanNeverSignInWithGoogleAndIsLeftUntouched() throws Exception {
        String hash = passwordService.hash("Secret123!");
        User admin = userRepository.saveAndFlush(User.register("Admin User", "admin.existing@example.com", null,
                hash, Role.ADMIN, Instant.now()));
        googleOAuthClient.setHandler(code -> verified("google-sub-admin", "admin.existing@example.com"));

        mockMvc.perform(callback("admin-code").cookie(new Cookie(OAuthController.OAUTH_ROLE_COOKIE, "CUSTOMER")))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_blocked"))
                .andExpect(cookie().doesNotExist(AuthController.REFRESH_COOKIE_NAME));

        User reloaded = userRepository.findById(admin.getId()).orElseThrow();
        assertThat(reloaded.getRole()).isEqualTo(Role.ADMIN);
        assertThat(reloaded.getGoogleId()).isNull();
        assertThat(reloaded.getPasswordHash()).isEqualTo(hash);
    }

    @Test
    void anAdministratorAlreadyLinkedToGoogleIsAlsoBlocked() throws Exception {
        userRepository.saveAndFlush(User.registerGoogle("Linked Admin", "linked.admin@example.com", "google-sub-la",
                null, Role.ADMIN, Instant.now()));
        googleOAuthClient.setHandler(code -> verified("google-sub-la", "linked.admin@example.com"));

        mockMvc.perform(callback("code"))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_blocked"));
    }

    @Test
    void anAccountLinkedToAnotherGoogleAccountIsBlocked() throws Exception {
        User linked = userRepository.saveAndFlush(User.registerGoogle("Linked", "linked@example.com", "google-sub-old",
                null, Role.CUSTOMER, Instant.now()));
        googleOAuthClient.setHandler(code -> verified("google-sub-new", "linked@example.com"));

        mockMvc.perform(callback("code"))
                .andExpect(header().string("Location", CUSTOMER_APP + "/login?error=google_blocked"));

        assertThat(userRepository.findById(linked.getId()).orElseThrow().getGoogleId()).isEqualTo("google-sub-old");
    }

    // ---------------------------------------------------------------- service and start-up log

    @Test
    void theServiceRefusesAnAnswerWithoutAnEmail() {
        assertThatThrownBy(() -> authService.handleGoogleLogin(new GoogleUserInfo("g-1", "", "Name", null, true)))
                .isInstanceOf(GoogleSignInException.class)
                .extracting(e -> ((GoogleSignInException) e).reason())
                .isEqualTo(GoogleSignInException.Reason.FAILED);
    }

    @Test
    void theStartUpLogNamesTheRedirectUriButNotTheSecret(CapturedOutput output) {
        controller.logGoogleSignInStatus();
        assertThat(output)
                .contains("Google sign-in is on")
                .contains("http://localhost:8080/api/v1/auth/google/callback")
                .doesNotContain("test-google-client-secret");
    }

    private static GoogleUserInfo verified(String googleId, String email) {
        return new GoogleUserInfo(googleId, email, "Test Person", null, true);
    }

    /** A callback with a matching state; {@code code} null leaves the code out. */
    private static MockHttpServletRequestBuilder callback(String code) {
        MockHttpServletRequestBuilder request = get("/api/v1/auth/google/callback")
                .param("state", STATE)
                .cookie(new Cookie(OAuthController.OAUTH_STATE_COOKIE, STATE));
        return code == null ? request : request.param("code", code);
    }
}
