package lk.swiftdrop.identity.security;

import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.text.ParseException;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import lk.swiftdrop.identity.common.ErrorCode;
import lk.swiftdrop.identity.common.UnauthorizedException;
import lk.swiftdrop.identity.config.AppProperties;
import lk.swiftdrop.identity.dto.GoogleUserInfo;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;

/**
 * Exchanges the authorization code at Google's token endpoint and reads the person from the returned ID token.
 *
 * <p>The ID token comes straight from Google over TLS in answer to our own authenticated request (client secret), so,
 * as OpenID Connect Core 3.1.3.7 allows, TLS stands in for checking its signature. The issuer and the audience are still
 * checked, so a token minted for another application is never accepted. Failures throw with a fixed message and are
 * logged once by the caller; nothing here logs the code, the tokens or the email address.
 */
@Component
public class DefaultGoogleOAuthClient implements GoogleOAuthClient {

    private static final String GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
    private static final Set<String> GOOGLE_ISSUERS = Set.of("https://accounts.google.com", "accounts.google.com");

    private final RestClient restClient;
    private final AppProperties properties;

    public DefaultGoogleOAuthClient(AppProperties properties) {
        this.properties = properties;
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(5));
        factory.setReadTimeout(Duration.ofSeconds(5));
        this.restClient = RestClient.builder().requestFactory(factory).build();
    }

    @Override
    public GoogleUserInfo exchangeCode(String code) {
        MultiValueMap<String, String> body = new LinkedMultiValueMap<>();
        body.add("code", code);
        body.add("client_id", properties.google().clientId());
        body.add("client_secret", properties.google().clientSecret());
        body.add("redirect_uri", properties.google().redirectUri());
        body.add("grant_type", "authorization_code");

        Map<String, Object> response;
        try {
            response = restClient.post()
                    .uri(GOOGLE_TOKEN_URL)
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(body)
                    .retrieve()
                    .body(new ParameterizedTypeReference<>() {});
        } catch (Exception e) {
            throw new UnauthorizedException(ErrorCode.INVALID_TOKEN, "Google authorization code exchange failed");
        }
        if (response == null || !(response.get("id_token") instanceof String idToken)) {
            throw new UnauthorizedException(ErrorCode.INVALID_TOKEN, "Google token response did not contain id_token");
        }
        return readIdToken(idToken, properties.google().clientId());
    }

    /** Reads and checks the claims of a Google ID token (issuer, audience, subject, email). */
    static GoogleUserInfo readIdToken(String idToken, String clientId) {
        JWTClaimsSet claims;
        try {
            claims = SignedJWT.parse(idToken).getJWTClaimsSet();
        } catch (ParseException e) {
            throw new UnauthorizedException(ErrorCode.INVALID_TOKEN, "Failed to parse Google ID token claims");
        }
        if (claims.getIssuer() == null || !GOOGLE_ISSUERS.contains(claims.getIssuer())) {
            throw new UnauthorizedException(ErrorCode.INVALID_TOKEN, "Google ID token has an unexpected issuer");
        }
        if (claims.getAudience() == null || !claims.getAudience().contains(clientId)) {
            throw new UnauthorizedException(ErrorCode.INVALID_TOKEN, "Google ID token was issued for another client");
        }
        return new GoogleUserInfo(
                claims.getSubject(),
                stringClaim(claims, "email"),
                stringClaim(claims, "name"),
                stringClaim(claims, "picture"),
                isEmailVerified(claims));
    }

    /**
     * ID tokens carry {@code email_verified}, the older userinfo answer {@code verified_email}; either may be a JSON
     * boolean or the text "true". Anything else, including a missing claim, counts as not verified.
     */
    static boolean isEmailVerified(JWTClaimsSet claims) {
        for (String name : new String[] {"email_verified", "verified_email"}) {
            Object value = claims.getClaim(name);
            if (value instanceof Boolean flag) {
                return flag;
            }
            if (value instanceof String text) {
                return "true".equalsIgnoreCase(text.trim());
            }
        }
        return false;
    }

    private static String stringClaim(JWTClaimsSet claims, String name) {
        return claims.getClaim(name) instanceof String value ? value : null;
    }
}
