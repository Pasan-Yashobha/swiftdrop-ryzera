package lk.swiftdrop.dispatch.client;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import lk.swiftdrop.dispatch.common.CorrelationIdFilter;
import lk.swiftdrop.dispatch.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.web.client.RestTemplateBuilder;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

/**
 * Client for Pricing & Zones service to retrieve neighbouring delivery zones.
 * Answers are cached for the configured TTL (10 minutes by default). Pricing does not publish zone neighbours today
 * ({@code GET /internal/zones/{id}/neighbours} is the contract Dispatch would use), so a failed lookup is reported as
 * "unknown" and remembered for a minute instead of being asked again for every parcel.
 */
@Component
public class PricingZoneClient {

    private static final Logger log = LoggerFactory.getLogger(PricingZoneClient.class);
    private static final Duration RETRY_AFTER_FAILURE = Duration.ofSeconds(60);

    private final RestTemplate restTemplate;
    private final String baseUrl;
    private final String internalToken;
    private final Duration cacheTtl;
    private final Map<UUID, Lookup> cache = new ConcurrentHashMap<>();

    private record Lookup(Optional<Set<UUID>> neighbours, Instant expiresAt) {
        boolean isExpired(Instant now) {
            return !now.isBefore(expiresAt);
        }
    }

    @Autowired
    public PricingZoneClient(RestTemplateBuilder builder, AppProperties properties) {
        this(builder
                .setConnectTimeout(Duration.ofSeconds(3))
                .setReadTimeout(Duration.ofSeconds(3))
                .build(), properties);
    }

    PricingZoneClient(RestTemplate restTemplate, AppProperties properties) {
        this.restTemplate = restTemplate;
        AppProperties.Integration integration = properties.integration();
        this.baseUrl = integration != null && integration.pricingServiceUrl() != null
                ? integration.pricingServiceUrl()
                : "http://pricing:8080";
        this.internalToken = integration != null ? integration.internalToken() : null;
        int ttlMinutes = properties.dispatch() != null ? properties.dispatch().zoneCacheTtlMinutes() : 10;
        this.cacheTtl = Duration.ofMinutes(ttlMinutes);
    }

    /**
     * @return the zones next to {@code zoneId} (an empty set when the zone has none), or empty when they cannot be
     *         determined because Pricing does not provide them or cannot be reached
     */
    public Optional<Set<UUID>> getNeighbours(UUID zoneId) {
        if (zoneId == null) {
            return Optional.empty();
        }

        Instant now = Instant.now();
        Lookup cached = cache.get(zoneId);
        if (cached != null && !cached.isExpired(now)) {
            return cached.neighbours();
        }

        try {
            Set<UUID> body = restTemplate.exchange(baseUrl + "/internal/zones/{zoneId}/neighbours", HttpMethod.GET,
                    new HttpEntity<>(headers()), new ParameterizedTypeReference<Set<UUID>>() { }, zoneId).getBody();
            Optional<Set<UUID>> neighbours = Optional.of(body == null ? Set.of()
                    : body.stream().filter(Objects::nonNull).collect(Collectors.toUnmodifiableSet()));
            cache.put(zoneId, new Lookup(neighbours, now.plus(cacheTtl)));
            return neighbours;
        } catch (RestClientException ex) {
            Optional<Set<UUID>> stale = cached != null ? cached.neighbours() : Optional.empty();
            log.warn("Neighbouring zones of zone {} are not available from the Pricing service at {} ({}){}",
                    zoneId, baseUrl, ex.getMessage(), stale.isPresent() ? "; using the last known answer" : "");
            cache.put(zoneId, new Lookup(stale, now.plus(RETRY_AFTER_FAILURE)));
            return stale;
        }
    }

    private HttpHeaders headers() {
        HttpHeaders headers = new HttpHeaders();
        if (StringUtils.hasText(internalToken)) {
            headers.set("X-Internal-Token", internalToken);
        }
        headers.set(CorrelationIdFilter.HEADER, CorrelationIdFilter.currentOrNew());
        return headers;
    }
}
