package lk.swiftdrop.identity.security;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.util.function.UnaryOperator;
import lk.swiftdrop.identity.common.UnauthorizedException;
import lk.swiftdrop.identity.config.AppProperties;
import lk.swiftdrop.identity.dto.GoogleUserInfo;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class GoogleOAuthClientTest {

    private static final String CLIENT_ID = "test-client.apps.example";
    private static RSAKey key;

    @BeforeAll
    static void generateKey() throws Exception {
        key = new RSAKeyGenerator(2048).generate();
    }

    @Test
    void googleUserInfoRecordStoresClaimsCorrectly() {
        GoogleUserInfo user = new GoogleUserInfo("g-123", "test@example.com", "Test User", "https://img", true);
        assertThat(user.googleId()).isEqualTo("g-123");
        assertThat(user.email()).isEqualTo("test@example.com");
        assertThat(user.name()).isEqualTo("Test User");
        assertThat(user.picture()).isEqualTo("https://img");
        assertThat(user.emailVerified()).isTrue();
    }

    @Test
    void defaultClientFailsGracefullyOnInvalidNetworkOrParams() {
        AppProperties.Security sec = new AppProperties.Security(
                "swiftdrop-identity", "", "", 900, 7, 30, "test-token",
                java.util.List.of("http://localhost:4200"), 5, 15, 4
        );
        AppProperties.GoogleOAuth google = new AppProperties.GoogleOAuth("dummy-id", "dummy-secret", "http://callback", "http://fe", "http://localhost:4201");
        AppProperties.Recovery recovery = new AppProperties.Recovery(15, "http://localhost:4200");
        AppProperties props = new AppProperties(sec, google, recovery, new AppProperties.Cookies(false));

        DefaultGoogleOAuthClient client = new DefaultGoogleOAuthClient(props);

        assertThatThrownBy(() -> client.exchangeCode("invalid-dummy-code"))
                .isInstanceOf(UnauthorizedException.class)
                .hasMessageContaining("Google authorization code exchange failed");
    }

    @Test
    void readsTheClaimsOfAGoogleIdToken() throws Exception {
        GoogleUserInfo user = DefaultGoogleOAuthClient.readIdToken(idToken(b -> b.claim("email_verified", true)), CLIENT_ID);

        assertThat(user.googleId()).isEqualTo("google-sub-1");
        assertThat(user.email()).isEqualTo("nimali@example.com");
        assertThat(user.name()).isEqualTo("Nimali Perera");
        assertThat(user.picture()).isEqualTo("https://images.example/p.png");
        assertThat(user.emailVerified()).isTrue();
    }

    @Test
    void acceptsTheVerifiedFlagAsTextAndUnderItsOlderName() throws Exception {
        assertThat(DefaultGoogleOAuthClient.readIdToken(idToken(b -> b.claim("email_verified", "true")), CLIENT_ID)
                .emailVerified()).isTrue();
        assertThat(DefaultGoogleOAuthClient.readIdToken(idToken(b -> b.claim("verified_email", true)), CLIENT_ID)
                .emailVerified()).isTrue();
    }

    @Test
    void treatsAMissingOrFalseVerifiedFlagAsUnverified() throws Exception {
        assertThat(DefaultGoogleOAuthClient.readIdToken(idToken(b -> b), CLIENT_ID).emailVerified()).isFalse();
        assertThat(DefaultGoogleOAuthClient.readIdToken(idToken(b -> b.claim("email_verified", false)), CLIENT_ID)
                .emailVerified()).isFalse();
        assertThat(DefaultGoogleOAuthClient.readIdToken(idToken(b -> b.claim("email_verified", "no")), CLIENT_ID)
                .emailVerified()).isFalse();
    }

    @Test
    void refusesATokenIssuedForAnotherClient() throws Exception {
        String token = idToken(b -> b.audience("someone-elses-client"));
        assertThatThrownBy(() -> DefaultGoogleOAuthClient.readIdToken(token, CLIENT_ID))
                .isInstanceOf(UnauthorizedException.class)
                .hasMessageContaining("another client");
    }

    @Test
    void refusesATokenFromAnotherIssuer() throws Exception {
        String token = idToken(b -> b.issuer("https://issuer.example"));
        assertThatThrownBy(() -> DefaultGoogleOAuthClient.readIdToken(token, CLIENT_ID))
                .isInstanceOf(UnauthorizedException.class)
                .hasMessageContaining("unexpected issuer");
    }

    @Test
    void refusesSomethingThatIsNotAToken() {
        assertThatThrownBy(() -> DefaultGoogleOAuthClient.readIdToken("not-a-token", CLIENT_ID))
                .isInstanceOf(UnauthorizedException.class)
                .hasMessageContaining("parse");
    }

    private static String idToken(UnaryOperator<JWTClaimsSet.Builder> customise) throws Exception {
        JWTClaimsSet.Builder builder = new JWTClaimsSet.Builder()
                .issuer("https://accounts.google.com")
                .audience(CLIENT_ID)
                .subject("google-sub-1")
                .claim("email", "nimali@example.com")
                .claim("name", "Nimali Perera")
                .claim("picture", "https://images.example/p.png");
        SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.RS256), customise.apply(builder).build());
        jwt.sign(new RSASSASigner(key));
        return jwt.serialize();
    }
}
