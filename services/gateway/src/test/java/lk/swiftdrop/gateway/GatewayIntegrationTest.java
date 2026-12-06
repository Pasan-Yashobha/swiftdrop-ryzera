package lk.swiftdrop.gateway;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import lk.swiftdrop.gateway.config.GatewayProperties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.reactive.AutoConfigureWebTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.core.env.Environment;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.io.IOException;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Starts the real gateway with a real Redis (Testcontainers) and a tiny fake backend that also
 * serves the JWKS. Tokens are real RS256 tokens signed in the test. Needs Docker running.
 */
@Testcontainers
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureWebTestClient
class GatewayIntegrationTest {

    private static final String ISSUER = "swiftdrop-identity";
    private static final String KEY_ID = "test-key";
    private static final String DEV_SECRET = "test-only-hmac-secret-0123456789-0123456789";
    private static final RSAKey KEY;
    private static final RSAKey ATTACKER_KEY; // same key id, different key
    private static final RSAKey ROTATED_KEY; // another key id: what Identity publishes after a restart with a new key
    private static final HttpServer BACKEND;
    private static final AtomicReference<String> JWKS = new AtomicReference<>();
    private static final AtomicReference<Headers> LAST_REQUEST = new AtomicReference<>();
    private static final AtomicReference<String> LAST_CALL = new AtomicReference<>(); // "METHOD /path?query"
    private static final AtomicReference<CountDownLatch> FIRST_EVENT_SEEN = new AtomicReference<>();
    private static final AtomicBoolean SECOND_EVENT_WAITED_FOR_CLIENT = new AtomicBoolean();

    static {
        try {
            KEY = new RSAKeyGenerator(2048).keyID(KEY_ID).generate();
            ATTACKER_KEY = new RSAKeyGenerator(2048).keyID(KEY_ID).generate();
            ROTATED_KEY = new RSAKeyGenerator(2048).keyID("rotated-key").generate();
            JWKS.set(new JWKSet(KEY.toPublicJWK()).toString());

            BACKEND = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            // one thread per request: the event stream below blocks its thread while it waits for the test
            BACKEND.setExecutor(Executors.newCachedThreadPool());
            BACKEND.createContext("/.well-known/jwks.json", exchange -> respond(exchange, JWKS.get()));
            BACKEND.createContext("/", exchange -> {
                LAST_REQUEST.set(exchange.getRequestHeaders());
                LAST_CALL.set(exchange.getRequestMethod() + " " + exchange.getRequestURI());
                respond(exchange, "{\"ok\":true}");
            });
            BACKEND.createContext("/api/v1/dispatch/stream", exchange -> {
                LAST_REQUEST.set(exchange.getRequestHeaders());
                LAST_CALL.set(exchange.getRequestMethod() + " " + exchange.getRequestURI());
                streamTwoEvents(exchange);
            });
            BACKEND.start();
        } catch (JOSEException | IOException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    @Container
    static GenericContainer<?> redis = new GenericContainer<>("redis:7-alpine")
            .withCommand("redis-server", "--requirepass", "testpw")
            .withExposedPorts(6379);

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        String backend = "http://127.0.0.1:" + BACKEND.getAddress().getPort();
        registry.add("swiftdrop.gateway.jwks-uri", () -> backend + "/.well-known/jwks.json");
        for (String service : List.of("identity", "parcel", "merchant", "dispatch", "courier", "tracking",
                "notification", "webhook", "reporting", "audit", "document")) {
            registry.add("swiftdrop.gateway.uris." + service, () -> backend);
        }
        // a port that was just released: nothing listens there, and it is a valid port number for the HTTP client
        registry.add("swiftdrop.gateway.uris.pricing", () -> "http://127.0.0.1:" + unusedPort());
        registry.add("spring.data.redis.host", redis::getHost);
        registry.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        registry.add("spring.data.redis.password", () -> "testpw");
        registry.add("swiftdrop.gateway.dev-hmac-secret", () -> DEV_SECRET);
        // small bucket so the rate-limit test is quick
        registry.add("swiftdrop.gateway.rate-limits.user.replenish-rate", () -> 1);
        registry.add("swiftdrop.gateway.rate-limits.user.burst-capacity", () -> 5);
    }

    @Autowired
    WebTestClient client;

    @Autowired
    RouteLocator routeLocator;

    @Autowired
    GatewayProperties properties;

    @Autowired
    Environment environment;

    // ---------------------------------------------------------------- authentication

    @Test
    void requestWithoutTokenIsRejectedWithStandardError() {
        client.get().uri("/api/v1/parcels/1")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().exists("X-Correlation-Id")
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHENTICATED")
                .jsonPath("$.status").isEqualTo(401)
                .jsonPath("$.path").isEqualTo("/api/v1/parcels/1");
    }

    @Test
    void publicAuthRouteIsProxiedWithoutToken() {
        client.post().uri("/api/v1/auth/login")
                .exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$.ok").isEqualTo(true);
    }

    @Test
    void signInProvidersAndTheGoogleRedirectsNeedNoToken() {
        for (String path : List.of("/api/v1/auth/providers", "/api/v1/auth/google?app=merchant",
                "/api/v1/auth/google/callback?state=s&code=c")) {
            client.get().uri(path)
                    .exchange()
                    .expectStatus().isOk();
            assertThat(LAST_CALL.get()).isEqualTo("GET " + path);
        }
    }

    @Test
    void theProvidersLookupHasThePublicLimitSoPageViewsDoNotUseUpTheSignInBudget() {
        // public limiter: burst 10; sign-in limiter: burst 600 (10 requests of 60 tokens)
        client.get().uri("/api/v1/auth/providers")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals("X-RateLimit-Burst-Capacity", "10");
        client.post().uri("/api/v1/auth/login")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals("X-RateLimit-Burst-Capacity", "600");
    }

    @Test
    void expiredTokenOnPublicRouteIsIgnored() throws Exception {
        String expired = token("user-expired-public", List.of("CUSTOMER"), ISSUER, minutes(-10), KEY);
        client.post().uri("/api/v1/auth/refresh")
                .header("Authorization", "Bearer " + expired)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void validTokenIsForwardedWithAuthorizationAndCorrelationHeaders() throws Exception {
        String token = token("user-forward", List.of("CUSTOMER"), ISSUER, minutes(10), KEY);

        client.get().uri("/api/v1/parcels/42")
                .header("Authorization", "Bearer " + token)
                .header("X-Correlation-Id", "test-corr-1")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals("X-Correlation-Id", "test-corr-1");

        assertThat(LAST_REQUEST.get().getFirst("Authorization")).isEqualTo("Bearer " + token);
        assertThat(LAST_REQUEST.get().getFirst("X-Correlation-Id")).isEqualTo("test-corr-1");
    }

    @Test
    void tokenSignedWithAnotherKeyIsRejected() throws Exception {
        String forged = token("user-forged", List.of("ADMIN"), ISSUER, minutes(10), ATTACKER_KEY);
        client.get().uri("/api/v1/parcels/1")
                .header("Authorization", "Bearer " + forged)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo("INVALID_TOKEN");
    }

    @Test
    void expiredTokenIsRejected() throws Exception {
        String expired = token("user-expired", List.of("CUSTOMER"), ISSUER, minutes(-10), KEY);
        client.get().uri("/api/v1/parcels/1")
                .header("Authorization", "Bearer " + expired)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo("INVALID_TOKEN");
    }

    @Test
    void tokenFromWrongIssuerIsRejected() throws Exception {
        String wrong = token("user-issuer", List.of("CUSTOMER"), "someone-else", minutes(10), KEY);
        client.get().uri("/api/v1/parcels/1")
                .header("Authorization", "Bearer " + wrong)
                .exchange()
                .expectStatus().isUnauthorized();
    }

    @Test
    void tokenSignedWithANewKeyIdIsAcceptedOnceTheKeySetIsReloaded() throws Exception {
        // the gateway now holds the key set that only has KEY
        client.get().uri("/api/v1/parcels/1")
                .header("Authorization", "Bearer " + token("user-before-rotation", List.of("CUSTOMER"), ISSUER, minutes(10), KEY))
                .exchange()
                .expectStatus().isOk();

        // Identity restarted with another key, so it publishes a new key id; the gateway sees an unknown id and reloads
        JWKS.set(new JWKSet(List.of(KEY.toPublicJWK(), ROTATED_KEY.toPublicJWK())).toString());

        client.get().uri("/api/v1/parcels/1")
                .header("Authorization", "Bearer " + token("user-after-rotation", List.of("CUSTOMER"), ISSUER, minutes(10), ROTATED_KEY))
                .exchange()
                .expectStatus().isOk();
    }

    // ---------------------------------------------------------------- authorization

    @Test
    void customerCannotCallAdminRoute() throws Exception {
        String token = token("user-customer", List.of("CUSTOMER"), ISSUER, minutes(10), KEY);
        client.get().uri("/api/v1/admin/audit-logs")
                .header("Authorization", "Bearer " + token)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody().jsonPath("$.code").isEqualTo("FORBIDDEN");
    }

    @Test
    void adminCanCallAdminRoute() throws Exception {
        String token = token("user-admin", List.of("ADMIN"), ISSUER, minutes(10), KEY);
        client.get().uri("/api/v1/admin/audit-logs")
                .header("Authorization", "Bearer " + token)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void dispatcherCanReadReportsButNotOtherAdminRoutes() throws Exception {
        String token = token("user-dispatcher", List.of("DISPATCHER"), ISSUER, minutes(10), KEY);
        client.get().uri("/api/v1/admin/reports/daily")
                .header("Authorization", "Bearer " + token)
                .exchange().expectStatus().isOk();
        client.get().uri("/api/v1/admin/audit-logs")
                .header("Authorization", "Bearer " + token)
                .exchange().expectStatus().isForbidden();
    }

    @Test
    void internalPathsAreNeverReachableFromOutside() throws Exception {
        client.get().uri("/internal/users/1").exchange().expectStatus().isUnauthorized();

        String token = token("user-internal", List.of("ADMIN"), ISSUER, minutes(10), KEY);
        client.get().uri("/internal/users/1")
                .header("Authorization", "Bearer " + token)
                .exchange().expectStatus().isForbidden();
    }

    // ---------------------------------------------------------------- CORS (answered by the gateway only)

    @Test
    void defaultOriginsCoverTheThreeAngularApps() {
        assertThat(properties.corsAllowedOrigins())
                .contains("http://localhost:4200", "http://localhost:4201", "http://localhost:4202");
    }

    @Test
    void browserOriginIsNotForwardedSoNoServiceAppliesItsOwnCorsList() throws Exception {
        String token = token("user-cors", List.of("CUSTOMER"), ISSUER, minutes(10), KEY);

        browser().get().uri("/api/v1/parcels/42")
                .header("Authorization", "Bearer " + token)
                .header("Origin", "http://localhost:4202") // the admin console
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals("Access-Control-Allow-Origin", "http://localhost:4202");

        assertThat(LAST_REQUEST.get().getFirst("Origin")).isNull();
        assertThat(LAST_REQUEST.get().getFirst("Authorization")).isEqualTo("Bearer " + token);
    }

    @Test
    void originIsNotForwardedOnPublicRoutesEither() {
        browser().post().uri("/api/v1/auth/login")
                .header("Origin", "http://localhost:4202")
                .exchange()
                .expectStatus().isOk();

        assertThat(LAST_REQUEST.get().getFirst("Origin")).isNull();
    }

    @Test
    void preflightIsAnsweredByTheGatewayItself() {
        LAST_REQUEST.set(null);

        browser().options().uri("/api/v1/auth/login")
                .header("Origin", "http://localhost:4202")
                .header("Access-Control-Request-Method", "POST")
                .header("Access-Control-Request-Headers", "content-type")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals("Access-Control-Allow-Origin", "http://localhost:4202")
                .expectHeader().valueMatches("Access-Control-Allow-Methods", ".*POST.*");

        assertThat(LAST_REQUEST.get()).isNull();
    }

    @Test
    void originThatIsNotOnTheListIsRejectedByTheGateway() {
        LAST_REQUEST.set(null);

        browser().post().uri("/api/v1/auth/login")
                .header("Origin", "http://evil.example")
                .exchange()
                .expectStatus().isForbidden();

        assertThat(LAST_REQUEST.get()).isNull();
    }

    // ---------------------------------------------------------------- reporting: merchant endpoint

    @Test
    void merchantReportsAreRoutedToReportingForSignedInUsersOnly() throws Exception {
        client.get().uri("/api/v1/merchant/reports/orders").exchange().expectStatus().isUnauthorized();

        String merchant = token("user-merchant", List.of("MERCHANT"), ISSUER, minutes(10), KEY);
        client.get().uri("/api/v1/merchant/reports/orders?from=2026-11-01&to=2026-11-30")
                .header("Authorization", "Bearer " + merchant)
                .exchange()
                .expectStatus().isOk();

        assertThat(LAST_CALL.get()).isEqualTo("GET /api/v1/merchant/reports/orders?from=2026-11-01&to=2026-11-30");
        assertThat(LAST_REQUEST.get().getFirst("Authorization")).isEqualTo("Bearer " + merchant);
    }

    // ---------------------------------------------------------------- dispatch live feed (SSE)

    @Test
    void liveFeedNeedsNoBearerTokenAndItsTicketReachesDispatch() {
        FIRST_EVENT_SEEN.set(null);

        List<String> events = client.get().uri("/api/v1/dispatch/stream?ticket=one-time-ticket")
                .accept(MediaType.TEXT_EVENT_STREAM)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().contentTypeCompatibleWith(MediaType.TEXT_EVENT_STREAM)
                .returnResult(String.class).getResponseBody()
                .collectList().block(Duration.ofSeconds(10));

        assertThat(events).containsExactly("one", "two");
        assertThat(LAST_CALL.get()).isEqualTo("GET /api/v1/dispatch/stream?ticket=one-time-ticket");
    }

    @Test
    void liveFeedEventsAreForwardedAsTheyHappenNotBufferedUntilTheStreamEnds() {
        CountDownLatch firstEventSeen = new CountDownLatch(1);
        FIRST_EVENT_SEEN.set(firstEventSeen);
        SECOND_EVENT_WAITED_FOR_CLIENT.set(false);
        try {
            List<String> events = client.get().uri("/api/v1/dispatch/stream?ticket=one-time-ticket")
                    .accept(MediaType.TEXT_EVENT_STREAM)
                    .exchange()
                    .expectStatus().isOk()
                    .returnResult(String.class).getResponseBody()
                    .doOnNext(data -> {
                        if ("one".equals(data)) {
                            firstEventSeen.countDown();
                        }
                    })
                    .collectList().block(Duration.ofSeconds(15));

            assertThat(events).containsExactly("one", "two");
            // the client had "one" while the backend was still holding back "two"
            assertThat(SECOND_EVENT_WAITED_FOR_CLIENT).isTrue();
        } finally {
            FIRST_EVENT_SEEN.set(null);
        }
    }

    @Test
    void liveFeedRouteHasNoCircuitBreakerOrResponseTimeoutButOtherDispatchCallsHaveABreaker() {
        Map<String, Route> routes = routeLocator.getRoutes().collectMap(Route::getId).block(Duration.ofSeconds(10));

        assertThat(routes).containsKeys("dispatch-stream", "dispatch", "tracking-stream");
        // same treatment as the other long-lived stream (live tracking): rate limit and header handling, no breaker
        assertThat(filtersOf(routes.get("dispatch-stream"))).noneMatch(filter -> filter.contains("CircuitBreaker"));
        assertThat(filtersOf(routes.get("dispatch-stream")))
                .anyMatch(filter -> filter.contains("RequestRateLimiter"))
                .anyMatch(filter -> filter.contains("RemoveRequestHeader"));
        assertThat(filtersOf(routes.get("tracking-stream"))).noneMatch(filter -> filter.contains("CircuitBreaker"));
        assertThat(filtersOf(routes.get("dispatch"))).anyMatch(filter -> filter.contains("CircuitBreaker"));
        // nothing that would cut an event stream after some seconds: no route or global response timeout
        assertThat(routes.get("dispatch-stream").getMetadata()).doesNotContainKey("response-timeout");
        assertThat(environment.getProperty("spring.cloud.gateway.server.webflux.httpclient.response-timeout")).isNull();
    }

    @Test
    void streamTicketIsIssuedOnlyToDispatchersAndAdmins() throws Exception {
        client.post().uri("/api/v1/dispatch/stream-ticket").exchange().expectStatus().isUnauthorized();

        String customer = token("user-stream-customer", List.of("CUSTOMER"), ISSUER, minutes(10), KEY);
        client.post().uri("/api/v1/dispatch/stream-ticket")
                .header("Authorization", "Bearer " + customer)
                .exchange().expectStatus().isForbidden();

        String dispatcher = token("user-stream-dispatcher", List.of("DISPATCHER"), ISSUER, minutes(10), KEY);
        client.post().uri("/api/v1/dispatch/stream-ticket")
                .header("Authorization", "Bearer " + dispatcher)
                .exchange().expectStatus().isOk();
        assertThat(LAST_CALL.get()).isEqualTo("POST /api/v1/dispatch/stream-ticket");
        assertThat(LAST_REQUEST.get().getFirst("Authorization")).isEqualTo("Bearer " + dispatcher);

        String admin = token("user-stream-admin", List.of("ADMIN"), ISSUER, minutes(10), KEY);
        client.post().uri("/api/v1/dispatch/stream-ticket")
                .header("Authorization", "Bearer " + admin)
                .exchange().expectStatus().isOk();
    }

    @Test
    void onlyGetOnTheStreamPathIsOpenWithoutAToken() {
        client.post().uri("/api/v1/dispatch/stream").exchange().expectStatus().isUnauthorized();
        client.get().uri("/api/v1/dispatch/stream/other").exchange().expectStatus().isUnauthorized();
        client.get().uri("/api/v1/dispatch/assignments").exchange().expectStatus().isUnauthorized();
    }

    // ---------------------------------------------------------------- public parcel lookup of the customer app

    @Test
    void parcelLookupByTrackingNumberNeedsNoToken() {
        // The customer app calls GET /api/v1/tracking/{trackingNo} without a token; it used to get 401 "Authentication is required".
        client.get().uri("/api/v1/tracking/SD260916RNB0E")
                .exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$.ok").isEqualTo(true);
        assertThat(LAST_CALL.get()).isEqualTo("GET /api/v1/tracking/SD260916RNB0E");
    }

    @Test
    void expiredTokenOnTheParcelLookupIsIgnored() throws Exception {
        String expired = token("user-expired-lookup", List.of("CUSTOMER"), ISSUER, minutes(-10), KEY);
        client.get().uri("/api/v1/tracking/SD260916RNB0E")
                .header("Authorization", "Bearer " + expired)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void onlyTheSingleSegmentGetLookupIsOpenAndTheRestOfTheTrackingPrefixStaysProtected() {
        client.get().uri("/api/v1/tracking/SD260916RNB0E/stream").exchange().expectStatus().isUnauthorized();
        client.post().uri("/api/v1/tracking/SD260916RNB0E").exchange().expectStatus().isUnauthorized();
        client.get().uri("/api/v1/tracking").exchange().expectStatus().isUnauthorized();
    }

    @Test
    void parcelLookupRouteComesBeforeTheTrackingStreamRoute() {
        List<String> ids = routeLocator.getRoutes().map(Route::getId).collectList().block(Duration.ofSeconds(10));

        assertThat(ids).contains("parcel-public-tracking", "tracking-stream");
        assertThat(ids.indexOf("parcel-public-tracking")).isLessThan(ids.indexOf("tracking-stream"));
    }

    // ---------------------------------------------------------------- resilience and errors

    @Test
    void backendThatIsDownGivesStandard503() throws Exception {
        String token = token("user-down", List.of("CUSTOMER"), ISSUER, minutes(10), KEY);
        client.get().uri("/api/v1/quotes/1")
                .header("Authorization", "Bearer " + token)
                .exchange()
                .expectStatus().isEqualTo(503)
                .expectBody().jsonPath("$.code").isEqualTo("SERVICE_UNAVAILABLE");
    }

    @Test
    void unknownPathGivesStandard404() throws Exception {
        String token = token("user-404", List.of("CUSTOMER"), ISSUER, minutes(10), KEY);
        client.get().uri("/api/v1/does-not-exist")
                .header("Authorization", "Bearer " + token)
                .exchange()
                .expectStatus().isNotFound()
                .expectBody().jsonPath("$.code").isEqualTo("NOT_FOUND");
    }

    // ---------------------------------------------------------------- rate limit, health

    @Test
    void tooManyRequestsFromOneUserGet429() throws Exception {
        String token = token("user-ratelimit-" + UUID.randomUUID(), List.of("CUSTOMER"), ISSUER, minutes(10), KEY);
        AtomicInteger limited = new AtomicInteger();
        for (int i = 0; i < 12; i++) {
            client.get().uri("/api/v1/parcels/1")
                    .header("Authorization", "Bearer " + token)
                    .exchange()
                    .expectStatus().value(status -> {
                        if (status == 429) {
                            limited.incrementAndGet();
                        }
                    });
        }
        assertThat(limited.get()).isGreaterThan(0);
    }

    @Test
    void healthEndpointIsPublic() {
        client.get().uri("/actuator/health").exchange().expectStatus().isOk();
    }

    @Test
    void systemHealthIsForAdminsOnly() throws Exception {
        String customer = token("user-sys-customer", List.of("CUSTOMER"), ISSUER, minutes(10), KEY);
        client.get().uri("/api/v1/admin/system/health")
                .header("Authorization", "Bearer " + customer)
                .exchange().expectStatus().isForbidden();

        String admin = token("user-sys-admin", List.of("ADMIN"), ISSUER, minutes(10), KEY);
        client.get().uri("/api/v1/admin/system/health")
                .header("Authorization", "Bearer " + admin)
                .exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$[0].service").exists();
    }

    // ---------------------------------------------------------------- development tokens (local only)

    @Test
    void developmentTokenIsAcceptedWhenTheDevSecretIsConfigured() throws Exception {
        // what Merchant's /api/v1/dev/tokens issues: HS256, "role" claim only
        client.get().uri("/api/v1/admin/audit-logs")
                .header("Authorization", "Bearer " + devToken("dev-admin", "ADMIN", DEV_SECRET))
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void developmentTokenWithTheWrongSecretIsRejected() throws Exception {
        client.get().uri("/api/v1/admin/audit-logs")
                .header("Authorization", "Bearer " + devToken("dev-admin", "ADMIN", "another-secret-0123456789-0123456789-xx"))
                .exchange()
                .expectStatus().isUnauthorized();
    }

    @Test
    void developmentTokenStillNeedsTheRightRole() throws Exception {
        client.get().uri("/api/v1/admin/audit-logs")
                .header("Authorization", "Bearer " + devToken("dev-customer", "CUSTOMER", DEV_SECRET))
                .exchange()
                .expectStatus().isForbidden();
    }

    // ---------------------------------------------------------------- helpers

    /** The injected client calls the application in memory, so its requests have no Host; a browser's always has one. */
    private WebTestClient browser() {
        return client.mutate().baseUrl("http://localhost:8080").build();
    }

    private static List<String> filtersOf(Route route) {
        return route.getFilters().stream().map(Object::toString).toList();
    }

    private static Date minutes(int fromNow) {
        return new Date(System.currentTimeMillis() + fromNow * 60_000L);
    }

    private static String token(String subject, List<String> roles, String issuer, Date expiry, RSAKey key)
            throws JOSEException {
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .issuer(issuer)
                .subject(subject)
                .claim("roles", roles)
                .claim("role", roles.get(0))
                .issueTime(new Date())
                .expirationTime(expiry)
                .build();
        SignedJWT jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.getKeyID()).build(), claims);
        jwt.sign(new RSASSASigner(key));
        return jwt.serialize();
    }

    private static String devToken(String subject, String role, String secret) throws JOSEException {
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .subject(subject)
                .claim("role", role)
                .issueTime(new Date())
                .expirationTime(minutes(10))
                .build();
        SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
        jwt.sign(new MACSigner(secret.getBytes(StandardCharsets.UTF_8)));
        return jwt.serialize();
    }

    private static int unusedPort() {
        try (ServerSocket socket = new ServerSocket(0)) {
            return socket.getLocalPort();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static void respond(HttpExchange exchange, String body) throws IOException {
        exchange.getRequestBody().readAllBytes();
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }

    /** Sends "one", then waits until the test has received it before sending "two": a buffering proxy would stall. */
    private static void streamTwoEvents(HttpExchange exchange) throws IOException {
        exchange.getRequestBody().readAllBytes();
        exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
        exchange.sendResponseHeaders(200, 0); // chunked
        try (OutputStream out = exchange.getResponseBody()) {
            out.write("event: assignment\ndata: one\n\n".getBytes(StandardCharsets.UTF_8));
            out.flush();
            CountDownLatch firstEventSeen = FIRST_EVENT_SEEN.get();
            try {
                SECOND_EVENT_WAITED_FOR_CLIENT.set(firstEventSeen != null && firstEventSeen.await(5, TimeUnit.SECONDS));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            out.write("event: assignment\ndata: two\n\n".getBytes(StandardCharsets.UTF_8));
            out.flush();
        }
    }
}
