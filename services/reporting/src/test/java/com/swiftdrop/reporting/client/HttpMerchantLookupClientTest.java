package com.swiftdrop.reporting.client;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import com.swiftdrop.reporting.config.AppProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.MDC;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A real HTTP server on 127.0.0.1 plays the Merchant Service. */
class HttpMerchantLookupClientTest {

    private static final String USER_ID = "7e2f9a10-3c5d-4b8a-9e61-0d4f2a8c6b33";
    private static final UUID MERCHANT_ID = UUID.fromString("9a1e6d3c-52a4-4c3b-8d0e-7b2f4a6c1d55");

    /** One request as the fake Merchant Service saw it. */
    private record Seen(String method, String path, String authorization, String correlationId) {
    }

    private static final class MutableClock extends Clock {
        private Instant now = Instant.parse("2026-11-05T08:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }

        void advance(Duration duration) {
            now = now.plus(duration);
        }
    }

    private HttpServer server;
    private final List<Seen> seen = new CopyOnWriteArrayList<>();
    private final MutableClock clock = new MutableClock();

    @AfterEach
    void stop() {
        MDC.clear();
        if (server != null) {
            server.stop(0);
        }
    }

    private interface Responder {
        void respond(HttpExchange exchange) throws IOException;
    }

    private HttpMerchantLookupClient clientAnswering(Responder responder) throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            try {
                seen.add(new Seen(exchange.getRequestMethod(), exchange.getRequestURI().getPath(),
                        exchange.getRequestHeaders().getFirst("Authorization"),
                        exchange.getRequestHeaders().getFirst("X-Correlation-ID")));
                responder.respond(exchange);
            } finally {
                exchange.close();
            }
        });
        server.start();
        return client("http://127.0.0.1:" + server.getAddress().getPort(), 500, 60_000);
    }

    private HttpMerchantLookupClient client(String baseUrl, int timeoutMs, long cacheTtlMs) {
        AppProperties properties = new AppProperties();
        properties.getMerchant().setBaseUrl(baseUrl);
        properties.getMerchant().setTimeoutMs(timeoutMs);
        properties.getMerchant().setCacheTtlMs(cacheTtlMs);
        return new HttpMerchantLookupClient(properties, clock);
    }

    private static void reply(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
        if (bytes.length > 0) {
            exchange.getResponseBody().write(bytes);
        }
    }

    private static String merchantJson() {
        return "{\"id\":\"" + MERCHANT_ID + "\",\"businessName\":\"Acme\",\"status\":\"APPROVED\",\"rateLimitPerMinute\":60}";
    }

    @Test
    @DisplayName("asks GET /api/v1/merchants/me with the user's own token and returns the merchant id of the answer")
    void findsTheMerchantOfTheCaller() throws Exception {
        HttpMerchantLookupClient client = clientAnswering(exchange -> reply(exchange, 200, merchantJson()));
        MDC.put("correlationId", "corr-42");

        Optional<UUID> merchantId = client.findMerchantId(USER_ID, "the.user.token");

        assertThat(merchantId).contains(MERCHANT_ID);
        assertThat(seen).singleElement().isEqualTo(
                new Seen("GET", "/api/v1/merchants/me", "Bearer the.user.token", "corr-42"));
    }

    @Test
    @DisplayName("a merchant that was found is remembered for the cache time, then asked again")
    void remembersAFoundMerchantForTheCacheTime() throws Exception {
        HttpMerchantLookupClient client = clientAnswering(exchange -> reply(exchange, 200, merchantJson()));

        client.findMerchantId(USER_ID, "token-1");
        client.findMerchantId(USER_ID, "token-2");
        assertThat(seen).hasSize(1);

        clock.advance(Duration.ofSeconds(59));
        client.findMerchantId(USER_ID, "token-3");
        assertThat(seen).hasSize(1);

        clock.advance(Duration.ofSeconds(2));
        client.findMerchantId(USER_ID, "token-4");
        assertThat(seen).hasSize(2);
        assertThat(seen.get(1).authorization()).isEqualTo("Bearer token-4");
    }

    @Test
    @DisplayName("different users are cached separately")
    void cachesPerUser() throws Exception {
        HttpMerchantLookupClient client = clientAnswering(exchange -> reply(exchange, 200, merchantJson()));

        client.findMerchantId(USER_ID, "token-a");
        client.findMerchantId(UUID.randomUUID().toString(), "token-b");

        assertThat(seen).hasSize(2);
    }

    @ParameterizedTest
    @ValueSource(ints = {404, 403})
    @DisplayName("404 and 403: the user has no merchant account; this is not remembered")
    void noMerchantAccount(int status) throws Exception {
        HttpMerchantLookupClient client = clientAnswering(exchange -> reply(exchange, status, "{\"code\":\"NOT_FOUND\"}"));

        assertThat(client.findMerchantId(USER_ID, "token")).isEmpty();
        assertThat(client.findMerchantId(USER_ID, "token")).isEmpty();

        assertThat(seen).hasSize(2);
    }

    @Test
    @DisplayName("a merchant who registers after a 404 is found by the next request")
    void aLaterRegistrationIsFound() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        HttpMerchantLookupClient client = clientAnswering(exchange -> {
            if (calls.getAndIncrement() == 0) {
                reply(exchange, 404, "{}");
            } else {
                reply(exchange, 200, merchantJson());
            }
        });

        assertThat(client.findMerchantId(USER_ID, "token")).isEmpty();
        assertThat(client.findMerchantId(USER_ID, "token")).contains(MERCHANT_ID);
    }

    @ParameterizedTest
    @ValueSource(ints = {401, 400, 500, 502, 503})
    @DisplayName("any other status is 'cannot answer', never 'no merchant'")
    void otherStatusesAreUnavailable(int status) throws Exception {
        HttpMerchantLookupClient client = clientAnswering(exchange -> reply(exchange, status, "{}"));

        assertThatThrownBy(() -> client.findMerchantId(USER_ID, "token"))
                .isInstanceOf(MerchantLookupClient.MerchantLookupUnavailableException.class)
                .hasMessageContaining("HTTP status " + status);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"id\":\"\"}", "{\"id\":\"not-a-uuid\"}", "[]", "\"text\""})
    @DisplayName("an answer without a merchant id is unusable")
    void unusableAnswers(String body) throws Exception {
        HttpMerchantLookupClient client = clientAnswering(exchange -> reply(exchange, 200, body));

        assertThatThrownBy(() -> client.findMerchantId(USER_ID, "token"))
                .isInstanceOf(MerchantLookupClient.MerchantLookupUnavailableException.class)
                .hasMessageContaining("unexpected response");
    }

    @Test
    @DisplayName("a Merchant Service that is too slow is unavailable")
    void slowMerchantService() throws Exception {
        HttpMerchantLookupClient client = clientAnswering(exchange -> {
            try {
                Thread.sleep(2_000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            reply(exchange, 200, merchantJson());
        });

        assertThatThrownBy(() -> client.findMerchantId(USER_ID, "token"))
                .isInstanceOf(MerchantLookupClient.MerchantLookupUnavailableException.class);
    }

    @Test
    @DisplayName("a Merchant Service that is not running is unavailable")
    void unreachableMerchantService() throws Exception {
        int port;
        try (var socket = new java.net.ServerSocket(0)) {
            port = socket.getLocalPort();
        }
        HttpMerchantLookupClient client = client("http://127.0.0.1:" + port, 500, 60_000);

        assertThatThrownBy(() -> client.findMerchantId(USER_ID, "token"))
                .isInstanceOf(MerchantLookupClient.MerchantLookupUnavailableException.class);
    }

    @Test
    @DisplayName("a redirect is not followed with the user's token")
    void redirectsAreNotFollowed() throws Exception {
        HttpMerchantLookupClient client = clientAnswering(exchange -> {
            exchange.getResponseHeaders().set("Location", "http://127.0.0.1:1/steal");
            exchange.sendResponseHeaders(302, -1);
        });

        assertThatThrownBy(() -> client.findMerchantId(USER_ID, "token"))
                .isInstanceOf(MerchantLookupClient.MerchantLookupUnavailableException.class)
                .hasMessageContaining("HTTP status 302");
        assertThat(seen).hasSize(1);
    }

    @Test
    @DisplayName("a cache time of 0 asks every time")
    void cacheCanBeSwitchedOff() throws Exception {
        clientAnswering(exchange -> reply(exchange, 200, merchantJson()));
        HttpMerchantLookupClient client = client("http://127.0.0.1:" + server.getAddress().getPort(), 500, 0);

        client.findMerchantId(USER_ID, "token");
        client.findMerchantId(USER_ID, "token");

        assertThat(seen).hasSize(2);
    }
}
