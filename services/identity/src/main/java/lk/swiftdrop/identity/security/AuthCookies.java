package lk.swiftdrop.identity.security;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import java.util.Arrays;
import lk.swiftdrop.identity.config.AppProperties;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

/**
 * Builds every cookie Identity sets, so they all share the same flags.
 *
 * <p>All of them are HttpOnly, SameSite=Lax and scoped to {@value #PATH}. That path is the same whichever way the API is
 * reached (the apps' nginx {@code /api/} proxy, the gateway, or Identity's own port), and browsers do not scope cookies
 * by port, so a refresh cookie set by the Google callback on one port is sent with the app's refresh call on another
 * port of the same host. Lax (not Strict) is needed because the callback is a top-level navigation coming from Google:
 * Strict cookies would not be sent there, and the state check would always fail. {@code Secure} follows COOKIE_SECURE.
 */
@Component
public class AuthCookies {

    public static final String PATH = "/api/v1/auth";
    public static final String REFRESH_COOKIE = "refreshToken";

    private final AppProperties properties;

    public AuthCookies(AppProperties properties) {
        this.properties = properties;
    }

    public void setRefreshToken(HttpServletResponse response, String refreshToken) {
        set(response, REFRESH_COOKIE, refreshToken, Duration.ofDays(properties.security().refreshTokenTtlDays()));
    }

    public void clearRefreshToken(HttpServletResponse response) {
        clear(response, REFRESH_COOKIE);
    }

    public void set(HttpServletResponse response, String name, String value, Duration maxAge) {
        response.addHeader(HttpHeaders.SET_COOKIE, build(name, value, maxAge).toString());
    }

    public void clear(HttpServletResponse response, String name) {
        set(response, name, "", Duration.ZERO);
    }

    public ResponseCookie build(String name, String value, Duration maxAge) {
        return ResponseCookie.from(name, value)
                .httpOnly(true)
                .secure(properties.cookies().secure())
                .sameSite("Lax")
                .path(PATH)
                .maxAge(maxAge)
                .build();
    }

    public static String read(HttpServletRequest request, String name) {
        if (request.getCookies() == null) {
            return null;
        }
        return Arrays.stream(request.getCookies())
                .filter(c -> name.equals(c.getName()))
                .map(Cookie::getValue)
                .findFirst()
                .orElse(null);
    }
}
