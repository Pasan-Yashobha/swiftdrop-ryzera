package lk.swiftdrop.dispatch.config;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer.Response;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class JwtDecoderConfigTest {

    private static final String SECRET = "test-only-hmac-secret-0123456789abcdef";
    private static final String ISSUER = "swiftdrop-identity";

    private static StubHttpServer identity;
    private static RSAKey identityKey;
    private static String jwksUri;

    private final JwtDecoderConfig config = new JwtDecoderConfig();

    @BeforeAll
    static void startIdentity() throws Exception {
        identityKey = new RSAKeyGenerator(2048).keyID("identity-key-1").generate();
        identity = StubHttpServer.start();
        identity.respondWith(request -> Response.json(200, new JWKSet(identityKey.toPublicJWK()).toString()));
        jwksUri = identity.baseUrl() + "/.well-known/jwks.json";
    }

    @AfterAll
    static void stopIdentity() {
        identity.close();
    }

    @Test
    @DisplayName("Identity tokens (RS256, via JWKS) are accepted in the default dev profile")
    void identityTokensAreAcceptedInTheDevProfile() throws Exception {
        JwtDecoder decoder = decoder("dev", jwksUri, ISSUER, null);

        Jwt jwt = decoder.decode(rsaToken(ISSUER, Instant.now().plusSeconds(60)));

        assertThat(jwt.getSubject()).isEqualTo("user-1");
        assertThat(jwt.<String>getClaim("role")).isEqualTo("DISPATCHER");
    }

    @Test
    @DisplayName("Identity tokens are accepted in production profiles")
    void identityTokensAreAcceptedInProduction() throws Exception {
        assertThat(decoder("prod", jwksUri, ISSUER, null).decode(rsaToken(ISSUER, Instant.now().plusSeconds(60))))
                .isNotNull();
    }

    @Test
    @DisplayName("The issuer is checked: a token from another issuer or without one is rejected")
    void issuerIsChecked() throws Exception {
        JwtDecoder decoder = decoder("prod", jwksUri, ISSUER, null);

        assertThatThrownBy(() -> decoder.decode(rsaToken("someone-else", Instant.now().plusSeconds(60))))
                .isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> decoder.decode(rsaToken(null, Instant.now().plusSeconds(60))))
                .isInstanceOf(JwtException.class);
    }

    @Test
    @DisplayName("Expired tokens are rejected")
    void expiredTokensAreRejected() throws Exception {
        JwtDecoder decoder = decoder("dev", jwksUri, ISSUER, null);

        assertThatThrownBy(() -> decoder.decode(rsaToken(ISSUER, Instant.now().minusSeconds(600))))
                .isInstanceOf(JwtException.class);
    }

    @Test
    @DisplayName("A token signed with a key that Identity does not publish is rejected")
    void foreignKeysAreRejected() throws Exception {
        RSAKey stranger = new RSAKeyGenerator(2048).keyID("identity-key-1").generate();
        String token = sign(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID("identity-key-1").build(),
                claims(ISSUER, Instant.now().plusSeconds(60)), new RSASSASigner(stranger));

        assertThatThrownBy(() -> decoder("dev", jwksUri, ISSUER, null).decode(token)).isInstanceOf(JwtException.class);
    }

    @Test
    @DisplayName("HS256 development tokens work next to Identity tokens in dev when the secret is provided")
    void developmentTokensAreAcceptedWhenTheSecretIsProvided() throws Exception {
        JwtDecoder decoder = decoder("dev", jwksUri, ISSUER, SECRET);

        // The dev token endpoints of the gateway and merchant services may or may not set an issuer
        assertThat(decoder.decode(hmacToken(SECRET, null, Instant.now().plusSeconds(60))).getSubject()).isEqualTo("user-1");
        assertThat(decoder.decode(hmacToken(SECRET, "whatever", Instant.now().plusSeconds(60)))).isNotNull();
        assertThat(decoder.decode(rsaToken(ISSUER, Instant.now().plusSeconds(60)))).isNotNull();
        assertThatThrownBy(() -> decoder.decode(hmacToken("another-secret-another-secret-123456", null,
                Instant.now().plusSeconds(60)))).isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> decoder.decode(hmacToken(SECRET, null, Instant.now().minusSeconds(600))))
                .isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> decoder.decode(rsaToken("someone-else", Instant.now().plusSeconds(60))))
                .isInstanceOf(JwtException.class);
    }

    @Test
    @DisplayName("Without an explicit secret there is no development token support, not even in dev")
    void developmentTokensAreRefusedWithoutAnExplicitSecret() throws Exception {
        for (String secret : new String[] {null, "", "  "}) {
            JwtDecoder decoder = decoder("dev", jwksUri, ISSUER, secret);

            assertThatThrownBy(() -> decoder.decode(hmacToken(SECRET, null, Instant.now().plusSeconds(60))))
                    .as("secret '%s'", secret).isInstanceOf(JwtException.class);
            // and not with the former built-in fallback secret either
            assertThatThrownBy(() -> decoder.decode(hmacToken("dev-only-hmac-secret-change-me-0123456789", null,
                    Instant.now().plusSeconds(60)))).isInstanceOf(JwtException.class);
        }
    }

    @Test
    @DisplayName("Development tokens are never accepted outside the dev and test profiles, even if a secret is configured")
    void developmentTokensAreRefusedInProduction() throws Exception {
        JwtDecoder decoder = decoder("prod", jwksUri, ISSUER, SECRET);

        assertThatThrownBy(() -> decoder.decode(hmacToken(SECRET, null, Instant.now().plusSeconds(60))))
                .isInstanceOf(JwtException.class);
        assertThat(decoder.decode(rsaToken(ISSUER, Instant.now().plusSeconds(60)))).isNotNull();
    }

    @Test
    @DisplayName("Dev and test can run on the secret alone when there is no JWKS")
    void secretOnlyDecoderInLocalProfiles() throws Exception {
        for (String profile : new String[] {"dev", "test"}) {
            JwtDecoder decoder = decoder(profile, null, ISSUER, SECRET);

            assertThat(decoder.decode(hmacToken(SECRET, null, Instant.now().plusSeconds(60)))).isNotNull();
            assertThatThrownBy(() -> decoder.decode(rsaToken(ISSUER, Instant.now().plusSeconds(60))))
                    .isInstanceOf(JwtException.class);
        }
    }

    @Test
    @DisplayName("Startup fails clearly when there is no way to verify tokens")
    void startupFailsWhenNothingIsConfigured() {
        assertThatThrownBy(() -> decoder("dev", null, ISSUER, null)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("IDENTITY_JWKS_URI").hasMessageContaining("DEV_JWT_HMAC_SECRET");
        assertThatThrownBy(() -> decoder("prod", "", ISSUER, SECRET)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("IDENTITY_JWKS_URI");
        assertThatThrownBy(() -> config.jwtDecoder(new AppProperties(null, null, null), new MockEnvironment()))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    @DisplayName("A development secret that is too short for HS256 stops the startup")
    void shortSecretStopsTheStartup() {
        assertThatThrownBy(() -> decoder("dev", jwksUri, ISSUER, "too-short")).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("at least 32 bytes");
    }

    @Test
    @DisplayName("Without a configured issuer the other checks still apply")
    void noIssuerConfigured() throws Exception {
        JwtDecoder decoder = decoder("dev", jwksUri, "", null);

        assertThat(decoder.decode(rsaToken("anyone", Instant.now().plusSeconds(60)))).isNotNull();
        assertThatThrownBy(() -> decoder.decode(rsaToken("anyone", Instant.now().minusSeconds(600))))
                .isInstanceOf(JwtException.class);
    }

    private JwtDecoder decoder(String profile, String jwks, String issuer, String secret) {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles(profile);
        return config.jwtDecoder(TestProperties.withSecurity(TestProperties.security(jwks, issuer, secret)), environment);
    }

    private static JWTClaimsSet claims(String issuer, Instant expiresAt) {
        JWTClaimsSet.Builder claims = new JWTClaimsSet.Builder()
                .subject("user-1")
                .claim("role", "DISPATCHER")
                .issueTime(Date.from(expiresAt.minusSeconds(3600)))
                .expirationTime(Date.from(expiresAt));
        if (issuer != null) {
            claims.issuer(issuer);
        }
        return claims.build();
    }

    private static String rsaToken(String issuer, Instant expiresAt) throws Exception {
        return sign(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(identityKey.getKeyID()).build(),
                claims(issuer, expiresAt), new RSASSASigner(identityKey));
    }

    private static String hmacToken(String secret, String issuer, Instant expiresAt) throws Exception {
        return sign(new JWSHeader(JWSAlgorithm.HS256), claims(issuer, expiresAt),
                new MACSigner(secret.getBytes(StandardCharsets.UTF_8)));
    }

    private static String sign(JWSHeader header, JWTClaimsSet claims, com.nimbusds.jose.JWSSigner signer) throws Exception {
        SignedJWT jwt = new SignedJWT(header, claims);
        jwt.sign(signer);
        return jwt.serialize();
    }
}
