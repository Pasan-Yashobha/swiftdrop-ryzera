package lk.swiftdrop.dispatch.config;

import java.nio.charset.StandardCharsets;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.util.StringUtils;

@Configuration
public class JwtDecoderConfig {

    private static final Logger log = LoggerFactory.getLogger(JwtDecoderConfig.class);
    private static final Profiles LOCAL_PROFILES = Profiles.of("dev", "test");
    private static final int MIN_HMAC_SECRET_BYTES = 32;

    /**
     * Verifies the RS256 access tokens of the Identity service against its JWKS and checks the issuer. In the dev and
     * test profiles the HS256 development tokens (from the gateway and merchant dev endpoints) are accepted as well, but
     * only when {@code DEV_JWT_HMAC_SECRET} is set explicitly; there is no built-in secret.
     */
    @Bean
    public JwtDecoder jwtDecoder(AppProperties properties, Environment environment) {
        AppProperties.Security security = properties.security();
        boolean hasJwks = security != null && StringUtils.hasText(security.jwksUri());
        boolean devTokens = security != null && StringUtils.hasText(security.devHmacSecret())
                && environment.acceptsProfiles(LOCAL_PROFILES);

        if (!hasJwks && !devTokens) {
            throw new IllegalStateException("No way to verify JWTs is configured: set IDENTITY_JWKS_URI "
                    + "(or DEV_JWT_HMAC_SECRET together with the dev profile for local development)");
        }

        NimbusJwtDecoder identity = null;
        if (hasJwks) {
            identity = NimbusJwtDecoder.withJwkSetUri(security.jwksUri())
                    .jwsAlgorithm(SignatureAlgorithm.RS256)
                    .build();
            identity.setJwtValidator(StringUtils.hasText(security.jwtIssuer())
                    ? JwtValidators.createDefaultWithIssuer(security.jwtIssuer())
                    : JwtValidators.createDefault());
        }
        if (!devTokens) {
            return identity;
        }

        byte[] secret = security.devHmacSecret().getBytes(StandardCharsets.UTF_8);
        if (secret.length < MIN_HMAC_SECRET_BYTES) {
            throw new IllegalStateException("DEV_JWT_HMAC_SECRET must be at least " + MIN_HMAC_SECRET_BYTES + " bytes long");
        }
        NimbusJwtDecoder development = NimbusJwtDecoder.withSecretKey(new SecretKeySpec(secret, "HmacSHA256"))
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
        development.setJwtValidator(JwtValidators.createDefault());
        log.warn("HS256 development tokens are accepted: DEV_JWT_HMAC_SECRET is set in a dev or test profile. "
                + "Never do this on a deployment that others can reach");
        if (identity == null) {
            return development;
        }

        NimbusJwtDecoder identityDecoder = identity;
        return token -> {
            try {
                return identityDecoder.decode(token);
            } catch (JwtException ex) {
                return development.decode(token);
            }
        };
    }
}
