package lk.swiftdrop.identity.controller;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.util.Arrays;
import java.util.UUID;
import lk.swiftdrop.identity.dto.AuthSessionResponse;
import lk.swiftdrop.identity.dto.LoginRequest;
import lk.swiftdrop.identity.dto.RefreshRequest;
import lk.swiftdrop.identity.dto.SignupRequest;
import lk.swiftdrop.identity.security.AuthCookies;
import lk.swiftdrop.identity.service.AuthService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    public static final String REFRESH_COOKIE_NAME = AuthCookies.REFRESH_COOKIE;

    private final AuthService authService;
    private final AuthCookies cookies;

    public AuthController(AuthService authService, AuthCookies cookies) {
        this.authService = authService;
        this.cookies = cookies;
    }

    @PostMapping("/signup")
    @ResponseStatus(HttpStatus.CREATED)
    public ResponseEntity<AuthSessionResponse> signup(@Valid @RequestBody SignupRequest request,
                                                      HttpServletResponse response) {
        AuthSessionResponse session = authService.signup(request);
        cookies.setRefreshToken(response, session.refreshToken());
        return ResponseEntity.status(HttpStatus.CREATED).body(session);
    }

    @PostMapping("/login")
    public ResponseEntity<AuthSessionResponse> login(@Valid @RequestBody LoginRequest request,
                                                     HttpServletRequest httpRequest,
                                                     HttpServletResponse response) {
        String clientIp = resolveClientIp(httpRequest);
        AuthSessionResponse session = authService.login(request, clientIp);
        cookies.setRefreshToken(response, session.refreshToken());
        return ResponseEntity.ok(session);
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthSessionResponse> refresh(@RequestBody(required = false) RefreshRequest request,
                                                       HttpServletRequest httpRequest,
                                                       HttpServletResponse response) {
        String rawToken = null;
        if (request != null && request.refreshToken() != null && !request.refreshToken().isBlank()) {
            rawToken = request.refreshToken();
        } else if (httpRequest.getCookies() != null) {
            rawToken = Arrays.stream(httpRequest.getCookies())
                    .filter(c -> REFRESH_COOKIE_NAME.equals(c.getName()))
                    .map(Cookie::getValue)
                    .findFirst()
                    .orElse(null);
        }

        AuthSessionResponse session = authService.refresh(rawToken);
        cookies.setRefreshToken(response, session.refreshToken());
        return ResponseEntity.ok(session);
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@RequestBody(required = false) RefreshRequest request,
                                       HttpServletRequest httpRequest,
                                       HttpServletResponse response,
                                       Authentication authentication) {
        String rawToken = null;
        if (request != null && request.refreshToken() != null) {
            rawToken = request.refreshToken();
        } else if (httpRequest.getCookies() != null) {
            rawToken = Arrays.stream(httpRequest.getCookies())
                    .filter(c -> REFRESH_COOKIE_NAME.equals(c.getName()))
                    .map(Cookie::getValue)
                    .findFirst()
                    .orElse(null);
        }

        UUID userId = null;
        if (authentication != null && authentication.isAuthenticated()) {
            try {
                userId = UUID.fromString(authentication.getName());
            } catch (Exception ignored) {
            }
        }

        authService.logout(rawToken, userId);
        cookies.clearRefreshToken(response);
        return ResponseEntity.ok().build();
    }

    private String resolveClientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }
}
