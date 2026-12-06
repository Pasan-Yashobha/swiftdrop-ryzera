package lk.swiftdrop.identity.controller;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import lk.swiftdrop.identity.config.AppProperties;
import lk.swiftdrop.identity.domain.Role;
import lk.swiftdrop.identity.dto.AuthSessionResponse;
import lk.swiftdrop.identity.dto.GoogleUserInfo;
import lk.swiftdrop.identity.security.AuthCookies;
import lk.swiftdrop.identity.security.GoogleOAuthClient;
import lk.swiftdrop.identity.security.TokenUtils;
import lk.swiftdrop.identity.service.AuthService;
import lk.swiftdrop.identity.service.GoogleSignInException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * Google sign-in, server-side authorization-code flow.
 *
 * <ol>
 *   <li>{@code GET /api/v1/auth/google?app=customer|merchant&role=...}: the browser navigates here from a "Continue with
 *       Google" link. Identity stores a random state, the app and the requested role in short-lived cookies and
 *       redirects to Google.</li>
 *   <li>{@code GET /api/v1/auth/google/callback}: Google sends the browser back with a code. Identity checks the state,
 *       exchanges the code, signs the person in, sets the refresh-token cookie and redirects to the app's
 *       {@value #LANDING_PATH} page, which turns the cookie into a session.</li>
 * </ol>
 *
 * <p>The browser is navigating, not calling an API, so every outcome is a 302 to one of the two configured app URLs
 * (never a URL taken from the request): success to the landing page, failure to {@code /login?error=<code>}.
 */
@RestController
@RequestMapping("/api/v1/auth")
public class OAuthController {

    private static final Logger log = LoggerFactory.getLogger(OAuthController.class);

    public static final String OAUTH_STATE_COOKIE = "oauth_state";
    public static final String OAUTH_ROLE_COOKIE = "oauth_role";
    public static final String OAUTH_APP_COOKIE = "oauth_app";
    public static final String LANDING_PATH = "/auth/callback";

    public static final String ERROR_UNAVAILABLE = "google_unavailable";
    public static final String ERROR_DENIED = "google_denied";
    public static final String ERROR_FAILED = "google_failed";
    public static final String ERROR_UNVERIFIED = "google_unverified";
    public static final String ERROR_BLOCKED = "google_blocked";

    private static final String GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
    private static final Duration FLOW_COOKIE_TTL = Duration.ofMinutes(10);

    /** The two apps a Google sign-in can return to. Anything else in {@code app} means the customer app. */
    enum App {
        CUSTOMER, MERCHANT;

        static App parse(String value) {
            return value != null && "merchant".equals(value.trim().toLowerCase(Locale.ROOT)) ? MERCHANT : CUSTOMER;
        }

        String baseUrl(AppProperties.GoogleOAuth google) {
            String url = this == MERCHANT ? google.merchantFrontendUrl() : google.frontendUrl();
            return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
        }
    }

    private final AppProperties properties;
    private final GoogleOAuthClient googleOAuthClient;
    private final AuthService authService;
    private final AuthCookies cookies;

    public OAuthController(AppProperties properties,
                           GoogleOAuthClient googleOAuthClient,
                           AuthService authService,
                           AuthCookies cookies) {
        this.properties = properties;
        this.googleOAuthClient = googleOAuthClient;
        this.authService = authService;
        this.cookies = cookies;
    }

    /** Which sign-in providers the apps may offer. Public; never contains configuration values. */
    @GetMapping("/providers")
    public ResponseEntity<Map<String, Boolean>> providers() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(Map.of("google", properties.google().isConfigured()));
    }

    @GetMapping("/google")
    public ResponseEntity<Void> initiateGoogleLogin(
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String app,
            HttpServletResponse response) {
        App target = App.parse(app);
        if (!properties.google().isConfigured()) {
            log.warn("Google sign-in was requested but is not set up (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are empty)");
            return toLogin(target, ERROR_UNAVAILABLE);
        }

        String state = TokenUtils.generateRawRefreshToken();
        cookies.set(response, OAUTH_STATE_COOKIE, state, FLOW_COOKIE_TTL);
        cookies.set(response, OAUTH_APP_COOKIE, target.name().toLowerCase(Locale.ROOT), FLOW_COOKIE_TTL);
        Role requestedRole = Role.parse(role).filter(Role::isSelfRegisterable).orElse(null);
        if (requestedRole != null) {
            cookies.set(response, OAUTH_ROLE_COOKIE, requestedRole.name(), FLOW_COOKIE_TTL);
        } else {
            // a role cookie left over from an abandoned attempt must not apply to this one
            cookies.clear(response, OAUTH_ROLE_COOKIE);
        }

        URI googleConsentUri = UriComponentsBuilder.fromUriString(GOOGLE_AUTH_URL)
                .queryParam("client_id", properties.google().clientId())
                .queryParam("redirect_uri", properties.google().redirectUri())
                .queryParam("response_type", "code")
                .queryParam("scope", "openid email profile")
                .queryParam("state", state)
                .queryParam("prompt", "select_account")
                .build()
                .encode()
                .toUri();
        return redirect(googleConsentUri);
    }

    @GetMapping("/google/callback")
    public ResponseEntity<Void> handleGoogleCallback(
            @RequestParam(required = false) String code,
            @RequestParam(required = false) String state,
            @RequestParam(required = false) String error,
            HttpServletRequest request,
            HttpServletResponse response) {
        App target = App.parse(AuthCookies.read(request, OAUTH_APP_COOKIE));
        String cookieState = AuthCookies.read(request, OAUTH_STATE_COOKIE);
        Role requestedRole = Role.parse(AuthCookies.read(request, OAUTH_ROLE_COOKIE))
                .filter(Role::isSelfRegisterable)
                .orElse(null);
        // single use: whatever happens next, this attempt is over
        cookies.clear(response, OAUTH_STATE_COOKIE);
        cookies.clear(response, OAUTH_ROLE_COOKIE);
        cookies.clear(response, OAUTH_APP_COOKIE);

        if (!properties.google().isConfigured()) {
            log.warn("Google sign-in callback reached but Google sign-in is not set up");
            return toLogin(target, ERROR_UNAVAILABLE);
        }
        if (error != null && !error.isBlank()) {
            boolean cancelled = "access_denied".equals(error);
            log.info("Google sign-in ended at Google: {}", cancelled ? "the person cancelled" : "Google returned an error");
            return toLogin(target, cancelled ? ERROR_DENIED : ERROR_FAILED);
        }
        if (cookieState == null || state == null || !constantTimeEquals(cookieState, state)) {
            log.warn("Google sign-in refused: the state is missing or does not match");
            return toLogin(target, ERROR_FAILED);
        }
        if (code == null || code.isBlank()) {
            log.warn("Google sign-in refused: Google sent no authorization code");
            return toLogin(target, ERROR_FAILED);
        }

        GoogleUserInfo googleUser;
        try {
            googleUser = googleOAuthClient.exchangeCode(code);
        } catch (RuntimeException e) {
            log.warn("Google sign-in failed: the code could not be exchanged ({})", e.getMessage());
            return toLogin(target, ERROR_FAILED);
        }

        AuthSessionResponse session;
        try {
            session = authService.handleGoogleLogin(googleUser, requestedRole);
        } catch (GoogleSignInException e) {
            String reason = switch (e.reason()) {
                case UNVERIFIED -> ERROR_UNVERIFIED;
                case BLOCKED -> ERROR_BLOCKED;
                case FAILED -> ERROR_FAILED;
            };
            log.info("Google sign-in refused: {}", e.getMessage());
            return toLogin(target, reason);
        } catch (RuntimeException e) {
            log.warn("Google sign-in failed while signing the person in ({})", e.getClass().getSimpleName());
            return toLogin(target, ERROR_FAILED);
        }

        cookies.setRefreshToken(response, session.refreshToken());
        return redirect(URI.create(target.baseUrl(properties.google()) + LANDING_PATH));
    }

    /** One line at start-up: the redirect URI to register at Google, or how to switch Google sign-in on. */
    @EventListener(ApplicationReadyEvent.class)
    public void logGoogleSignInStatus() {
        AppProperties.GoogleOAuth google = properties.google();
        if (google.isConfigured()) {
            log.info("Google sign-in is on. Authorized redirect URI to register in Google Cloud Console: {}",
                    google.redirectUri());
        } else {
            log.warn("Google sign-in is off. To switch it on, set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET "
                    + "(see docs/auth/google-oauth-setup.md)");
        }
    }

    private ResponseEntity<Void> toLogin(App target, String errorCode) {
        return redirect(URI.create(target.baseUrl(properties.google()) + "/login?error=" + errorCode));
    }

    private static ResponseEntity<Void> redirect(URI location) {
        return ResponseEntity.status(HttpStatus.FOUND)
                .cacheControl(CacheControl.noStore())
                .location(location)
                .build();
    }

    private static boolean constantTimeEquals(String a, String b) {
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }
}
