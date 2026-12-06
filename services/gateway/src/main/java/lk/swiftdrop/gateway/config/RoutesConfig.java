package lk.swiftdrop.gateway.config;

import org.springframework.cloud.gateway.filter.ratelimit.KeyResolver;
import org.springframework.cloud.gateway.filter.ratelimit.RedisRateLimiter;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.cloud.gateway.route.builder.GatewayFilterSpec;
import org.springframework.cloud.gateway.route.builder.RouteLocatorBuilder;
import org.springframework.cloud.gateway.route.builder.UriSpec;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;

import java.util.function.Function;

/**
 * Which URL prefix goes to which service. To add a service: add one route here and set its URI
 * in application.yml. Anything not listed here is not reachable from outside (404), including
 * every /internal/** path.
 */
@Configuration
public class RoutesConfig {

    @Bean
    public RouteLocator gatewayRoutes(RouteLocatorBuilder builder,
                                      GatewayProperties props,
                                      @Qualifier("userRateLimiter") RedisRateLimiter userLimiter,
                                      @Qualifier("merchantApiRateLimiter") RedisRateLimiter merchantApiLimiter,
                                      @Qualifier("authRateLimiter") RedisRateLimiter authLimiter,
                                      @Qualifier("publicRateLimiter") RedisRateLimiter publicLimiter,
                                      @Qualifier("userKeyResolver") KeyResolver userKey,
                                      @Qualifier("ipKeyResolver") KeyResolver ipKey,
                                      @Qualifier("credentialKeyResolver") KeyResolver credentialKey) {
        RouteLocatorBuilder.Builder routes = builder.routes()
                // ---- Identity (Member 2) ----
                // "Which sign-in buttons to show": a harmless public GET that every sign-in and sign-up page makes. It has
                // the public limiter, so page views do not use up the strict per-IP budget (10 per minute) of the real
                // sign-in calls, which would lock out people who share one address (a classroom, an office). Listed before
                // identity-auth, which matches the same prefix.
                .route("identity-auth-providers", r -> r
                        .method(HttpMethod.GET).and().path("/api/v1/auth/providers")
                        .filters(guarded("identity", publicLimiter, ipKey))
                        .uri(props.uri("identity")))
                .route("identity-auth", r -> r
                        .path("/api/v1/auth/**", "/.well-known/**")
                        .filters(guarded("identity", authLimiter, ipKey))
                        .uri(props.uri("identity")))
                .route("identity-users", r -> r
                        .path("/api/v1/users/**", "/api/v1/admin/users/**")
                        .filters(guarded("identity", userLimiter, userKey))
                        .uri(props.uri("identity")))

                // ---- Merchant (Member 3) ----
                .route("merchant-portal-api", r -> r
                        .path("/api/v1/merchants/**", "/api/v1/admin/merchants/**")
                        .filters(guarded("merchant", userLimiter, userKey))
                        .uri(props.uri("merchant")))
                .route("merchant-machine-api", r -> r
                        .path("/api/v1/merchant-api/**", "/api/v1/oauth/token")
                        .filters(guarded("merchant", merchantApiLimiter, credentialKey))
                        .uri(props.uri("merchant")))

                // ---- Parcel (Member 4), Pricing (5), Dispatch (6), Courier (7) ----
                .route("parcel", r -> r
                        .path("/api/v1/parcels/**")
                        .filters(guarded("parcel", userLimiter, userKey))
                        .uri(props.uri("parcel")))
                // Pricing (Member 5): fee estimate, quotes and zone directory
                .route("pricing", r -> r
                        .path("/api/v1/pricing/**",
                                "/api/v1/quotes/**",
                                "/api/v1/admin/zones/**",
                                "/api/v1/admin/rate-cards/**",
                                "/api/v1/admin/promo-codes/**")
                        .filters(guarded("pricing", userLimiter, userKey))
                        .uri(props.uri("pricing")))
                // AI assistant with MCP tools (Member 5). Its MCP endpoint (/mcp) stays internal.
                .route("assistant", r -> r
                        .path("/api/v1/assistant/**")
                        .filters(guarded("assistant", userLimiter, userKey))
                        .uri(props.uri("assistant")))
                // Live feed (SSE): EventSource cannot send an Authorization header, so Dispatch checks the one-time
                // ticket in the query string itself (see SecurityConfig). Long-lived, so no circuit breaker.
                // Listed before the general dispatch route, which would otherwise match first.
                .route("dispatch-stream", r -> r
                        .method(HttpMethod.GET).and().path("/api/v1/dispatch/stream")
                        .filters(streaming(userLimiter, ipKey))
                        .uri(props.uri("dispatch")))
                .route("dispatch", r -> r
                        .path("/api/v1/dispatch/**")
                        .filters(guarded("dispatch", userLimiter, userKey))
                        .uri(props.uri("dispatch")))
                .route("courier", r -> r
                        .path("/api/v1/courier/**")
                        .filters(guarded("courier", userLimiter, userKey))
                        .uri(props.uri("courier")))

                // ---- Tracking (Member 8): live stream has no circuit breaker (long-lived connection) ----
                .route("tracking-public", r -> r
                        .path("/api/v1/public/tracking/**")
                        .filters(guarded("tracking", publicLimiter, ipKey))
                        .uri(props.uri("tracking")))
                // The customer app's public lookup, GET /api/v1/tracking/{trackingNo}: the Parcel service answers it (status,
                // both cities and the milestones, no personal data) and it needs no token. Listed before tracking-stream,
                // which matches the same prefix; sub-paths such as /{trackingNo}/stream still go to the Tracking service.
                .route("parcel-public-tracking", r -> r
                        .method(HttpMethod.GET).and().path("/api/v1/tracking/{trackingNo}")
                        .filters(guarded("parcel", publicLimiter, ipKey))
                        .uri(props.uri("parcel")))
                .route("tracking-stream", r -> r
                        .path("/api/v1/tracking/**")
                        .filters(streaming(userLimiter, userKey))
                        .uri(props.uri("tracking")))

                // ---- Event consumers' admin APIs (Members 1, 5, 9, 10) ----
                .route("audit", r -> r
                        .path("/api/v1/admin/audit-logs/**")
                        .filters(guarded("audit", userLimiter, userKey))
                        .uri(props.uri("audit")))
                .route("notification", r -> r
                        .path("/api/v1/admin/notifications/**")
                        .filters(guarded("notification", userLimiter, userKey))
                        .uri(props.uri("notification")))
                .route("webhook", r -> r
                        .path("/api/v1/admin/webhooks/**")
                        .filters(guarded("webhook", userLimiter, userKey))
                        .uri(props.uri("webhook")))
                .route("reporting", r -> r
                        .path("/api/v1/admin/reports/**", "/api/v1/merchant/reports/**")
                        .filters(guarded("reporting", userLimiter, userKey))
                        .uri(props.uri("reporting")))
                // Document (Member 5): customer receipts and merchant invoices
                .route("document", r -> r
                        .path("/api/v1/receipts/**", "/api/v1/invoices/**")
                        .filters(guarded("document", userLimiter, userKey))
                        .uri(props.uri("document")));

        // Merchant's development-only token endpoint. Off unless GATEWAY_DEV_ROUTES=true.
        if (props.devRoutesEnabled()) {
            routes.route("merchant-dev", r -> r
                    .path("/api/v1/dev/**")
                    .filters(guarded("merchant", userLimiter, userKey))
                    .uri(props.uri("merchant")));
        }
        return routes.build();
    }

    /**
     * Rate limit + circuit breaker. The gateway alone answers CORS: the browser's Origin header is not passed on, so no
     * service applies its own origin list again (and a CORS header a service adds anyway is de-duplicated).
     */
    private static Function<GatewayFilterSpec, UriSpec> guarded(String service,
                                                                RedisRateLimiter limiter,
                                                                KeyResolver keyResolver) {
        return f -> f
                .removeRequestHeader(HttpHeaders.ORIGIN)
                .dedupeResponseHeader("Access-Control-Allow-Origin Access-Control-Allow-Credentials", "RETAIN_FIRST")
                .requestRateLimiter(c -> c.setRateLimiter(limiter).setKeyResolver(keyResolver))
                .circuitBreaker(c -> c.setName(service).setFallbackUri("forward:/fallback/" + service));
    }

    private static Function<GatewayFilterSpec, UriSpec> streaming(RedisRateLimiter limiter,
                                                                  KeyResolver keyResolver) {
        return f -> f
                .removeRequestHeader(HttpHeaders.ORIGIN)
                .dedupeResponseHeader("Access-Control-Allow-Origin Access-Control-Allow-Credentials", "RETAIN_FIRST")
                .requestRateLimiter(c -> c.setRateLimiter(limiter).setKeyResolver(keyResolver));
    }
}
