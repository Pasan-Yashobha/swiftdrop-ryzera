package com.swiftdrop.reporting.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.swiftdrop.reporting.common.CorrelationIdFilter;
import com.swiftdrop.reporting.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.net.http.HttpClient;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Asks the Merchant Service {@code GET /api/v1/merchants/me} with the user's own access token: that endpoint
 * answers with the merchant account of the caller, so no new endpoint and no shared secret are needed. A merchant
 * that was found is remembered for {@code reporting.merchant.cache-ttl-ms}; "no merchant" and failures are not,
 * so a merchant who registers a moment later is found by the next request.
 *
 * <p>404 and 403 mean the user has no (usable) merchant account. Every other failure (service down, timeout, 401,
 * 5xx, unreadable answer) raises {@link MerchantLookupUnavailableException}. The token and the Merchant
 * Service's answers are never logged.
 */
@Component
public class HttpMerchantLookupClient implements MerchantLookupClient {

    private static final Logger log = LoggerFactory.getLogger(HttpMerchantLookupClient.class);

    static final String ME_PATH = "/api/v1/merchants/me";

    private record Cached(UUID merchantId, Instant expiresAt) {
    }

    private final RestClient client;
    private final Duration cacheTtl;
    private final Clock clock;
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    public HttpMerchantLookupClient(AppProperties properties, Clock clock) {
        AppProperties.Merchant merchant = properties.getMerchant();
        Duration timeout = Duration.ofMillis(merchant.getTimeoutMs());
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .connectTimeout(timeout)
                .followRedirects(HttpClient.Redirect.NEVER)
                .version(HttpClient.Version.HTTP_1_1)
                .build());
        requestFactory.setReadTimeout(timeout);
        this.client = RestClient.builder().baseUrl(merchant.getBaseUrl()).requestFactory(requestFactory).build();
        this.cacheTtl = Duration.ofMillis(merchant.getCacheTtlMs());
        this.clock = clock;
    }

    @Override
    public Optional<UUID> findMerchantId(String userId, String bearerToken) {
        Instant now = clock.instant();
        Cached cached = cache.get(userId);
        if (cached != null && now.isBefore(cached.expiresAt())) {
            return Optional.of(cached.merchantId());
        }
        Optional<UUID> merchantId = fetch(bearerToken);
        if (merchantId.isPresent() && !cacheTtl.isZero()) {
            cache.put(userId, new Cached(merchantId.get(), now.plus(cacheTtl)));
        } else {
            cache.remove(userId);
        }
        return merchantId;
    }

    private Optional<UUID> fetch(String bearerToken) {
        ResponseEntity<JsonNode> response;
        try {
            response = client.get().uri(ME_PATH)
                    .headers(headers -> {
                        headers.setBearerAuth(bearerToken);
                        String correlationId = MDC.get(CorrelationIdFilter.CORRELATION_ID_MDC_KEY);
                        if (correlationId != null) {
                            headers.set(CorrelationIdFilter.CORRELATION_ID_HEADER, correlationId);
                        }
                    })
                    .retrieve()
                    .toEntity(JsonNode.class);
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            if (status == 404 || status == 403) {
                return Optional.empty();
            }
            throw unavailable("HTTP status " + status);
        } catch (RuntimeException e) {
            // Only the failure type: HTTP client messages can contain URLs.
            throw unavailable(e.getClass().getSimpleName());
        }
        if (!response.getStatusCode().is2xxSuccessful()) {
            // redirects are never followed: the user's token must not leave for another address
            throw unavailable("HTTP status " + response.getStatusCode().value());
        }
        JsonNode body = response.getBody();
        String id = body == null ? null : body.path("id").asText(null);
        try {
            return Optional.of(UUID.fromString(id == null ? "" : id.trim()));
        } catch (IllegalArgumentException notAUuid) {
            throw unavailable("unexpected response");
        }
    }

    private static MerchantLookupUnavailableException unavailable(String reason) {
        log.warn("The merchant account of the signed-in user cannot be looked up: {}", reason);
        return new MerchantLookupUnavailableException("Merchant Service unavailable: " + reason);
    }
}
