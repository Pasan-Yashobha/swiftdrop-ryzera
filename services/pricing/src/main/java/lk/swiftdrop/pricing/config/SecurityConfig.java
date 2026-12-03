package lk.swiftdrop.pricing.config;

import java.nio.charset.StandardCharsets;
import javax.crypto.spec.SecretKeySpec;
import lk.swiftdrop.pricing.common.ApiErrorWriter;
import lk.swiftdrop.pricing.security.InternalTokenFilter;
import lk.swiftdrop.pricing.security.JwtRoleConverter;
import org.springframework.core.annotation.Order;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.util.StringUtils;

@Configuration
public class SecurityConfig {
    /**
     * Service-to-service calls (the Parcel service accepting a quote): the shared internal token and nothing else,
     * no JWT is looked at. A missing or wrong token is a 401.
     */
    @Bean
    @Order(1)
    SecurityFilterChain internalFilterChain(HttpSecurity http,
                                            @Value("${pricing.security.internal-token:}") String internalToken,
                                            ApiErrorWriter errors)
            throws Exception {
        return http.securityMatcher("/internal/**")
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .addFilterBefore(new InternalTokenFilter(internalToken), AuthorizationFilter.class)
                .authorizeHttpRequests(auth -> auth.anyRequest().hasRole(InternalTokenFilter.ROLE))
                .exceptionHandling(handling -> handling
                        .authenticationEntryPoint(errors::unauthenticated)
                        .accessDeniedHandler(errors::forbidden))
                .build();
    }

    @Bean
    @Order(2)
    SecurityFilterChain securityFilterChain(HttpSecurity http, Environment environment, ApiErrorWriter errors)
            throws Exception {
        return http.csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> {
                    if (environment.acceptsProfiles(Profiles.of("dev"))) {
                        auth.requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/dev/tokens").permitAll();
                    }
                    auth.requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/prometheus").permitAll()
                        .requestMatchers("/api/v1/admin/**").hasRole("ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/pricing/zones")
                        .hasAnyRole("ADMIN", "CUSTOMER", "MERCHANT")
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/pricing/estimate")
                        .hasAnyRole("CUSTOMER", "MERCHANT")
                        .anyRequest().denyAll();
                })
                .oauth2ResourceServer(resource -> resource
                        .authenticationEntryPoint(errors::unauthenticated)
                        .accessDeniedHandler(errors::forbidden)
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(new JwtRoleConverter())))
                .exceptionHandling(handling -> handling
                        .authenticationEntryPoint(errors::unauthenticated)
                        .accessDeniedHandler(errors::forbidden))
                .build();
    }

    @Bean
    JwtDecoder jwtDecoder(Environment environment,
                          @Value("${IDENTITY_JWKS_URI:}") String jwksUri,
                          @Value("${DEV_JWT_HMAC_SECRET:}") String devSecret,
                          @Value("${JWT_ISSUER:}") String issuer) {
        NimbusJwtDecoder decoder;
        if (StringUtils.hasText(jwksUri)) {
            decoder = NimbusJwtDecoder.withJwkSetUri(jwksUri).build();
        } else if (environment.acceptsProfiles(Profiles.of("dev")) && StringUtils.hasText(devSecret)) {
            decoder = NimbusJwtDecoder.withSecretKey(new SecretKeySpec(
                    devSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"))
                    .macAlgorithm(MacAlgorithm.HS256).build();
        } else {
            throw new IllegalStateException("Set IDENTITY_JWKS_URI, or use the dev profile with DEV_JWT_HMAC_SECRET");
        }
        decoder.setJwtValidator(StringUtils.hasText(issuer)
                ? JwtValidators.createDefaultWithIssuer(issuer) : JwtValidators.createDefault());
        return decoder;
    }
}
