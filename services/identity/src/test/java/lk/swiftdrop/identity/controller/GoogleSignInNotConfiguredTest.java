package lk.swiftdrop.identity.controller;

import jakarta.servlet.http.Cookie;
import java.util.Map;
import lk.swiftdrop.identity.testsupport.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Google sign-in without a client secret (as on a fresh checkout) and with COOKIE_SECURE=true (as behind HTTPS). */
@TestPropertySource(properties = {
        "swiftdrop.google.client-secret=",
        "swiftdrop.cookies.secure=true"
})
@ExtendWith(OutputCaptureExtension.class)
class GoogleSignInNotConfiguredTest extends AbstractIntegrationTest {

    @Autowired
    private OAuthController controller;

    @Test
    void providersSaysGoogleIsOff() throws Exception {
        mockMvc.perform(get("/api/v1/auth/providers"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.google").value(false));
    }

    @Test
    void startingGoogleSignInReturnsToTheLoginPageOfTheRightApp() throws Exception {
        mockMvc.perform(get("/api/v1/auth/google"))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", "http://localhost:4200/login?error=google_unavailable"))
                .andExpect(cookie().doesNotExist(OAuthController.OAUTH_STATE_COOKIE));
        mockMvc.perform(get("/api/v1/auth/google").param("app", "merchant").param("role", "MERCHANT"))
                .andExpect(header().string("Location", "http://localhost:4201/login?error=google_unavailable"));
    }

    @Test
    void aCallbackIsAnsweredTheSameWayAndClearsTheFlowCookiesSecurely() throws Exception {
        mockMvc.perform(get("/api/v1/auth/google/callback")
                        .param("code", "code").param("state", "s")
                        .cookie(new Cookie(OAuthController.OAUTH_STATE_COOKIE, "s"),
                                new Cookie(OAuthController.OAUTH_APP_COOKIE, "merchant")))
                .andExpect(header().string("Location", "http://localhost:4201/login?error=google_unavailable"))
                .andExpect(cookie().maxAge(OAuthController.OAUTH_STATE_COOKIE, 0))
                .andExpect(cookie().secure(OAuthController.OAUTH_STATE_COOKIE, true));
    }

    @Test
    void theRefreshCookieIsSecureWhenCookieSecureIsOn() throws Exception {
        MockHttpServletResponse response = mockMvc.perform(post("/api/v1/auth/signup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(Map.of("fullName", "Secure Person", "email", "secure@example.com",
                                "password", "LongEnough1!"))))
                .andExpect(status().isCreated())
                .andExpect(cookie().secure(AuthController.REFRESH_COOKIE_NAME, true))
                .andExpect(cookie().httpOnly(AuthController.REFRESH_COOKIE_NAME, true))
                .andExpect(cookie().path(AuthController.REFRESH_COOKIE_NAME, "/api/v1/auth"))
                .andReturn().getResponse();
        assertThat(response.getHeaders("Set-Cookie")).anySatisfy(c -> assertThat(c).contains("SameSite=Lax"));

        mockMvc.perform(post("/api/v1/auth/logout"))
                .andExpect(cookie().maxAge(AuthController.REFRESH_COOKIE_NAME, 0))
                .andExpect(cookie().secure(AuthController.REFRESH_COOKIE_NAME, true));
    }

    @Test
    void theStartUpLogSaysHowToSwitchGoogleOn(CapturedOutput output) {
        controller.logGoogleSignInStatus();
        assertThat(output).contains("Google sign-in is off").contains("GOOGLE_CLIENT_ID");
    }
}
