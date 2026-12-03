package lk.swiftdrop.dispatch.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.dispatch.common.BadGatewayException;
import lk.swiftdrop.dispatch.common.ConflictException;
import lk.swiftdrop.dispatch.common.CorrelationIdFilter;
import lk.swiftdrop.dispatch.common.ErrorCode;
import lk.swiftdrop.dispatch.common.NotFoundException;
import lk.swiftdrop.dispatch.common.ServiceUnavailableException;
import lk.swiftdrop.dispatch.config.AppProperties;
import lk.swiftdrop.dispatch.dto.UnassignedParcel;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.web.client.RestTemplateBuilder;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

/**
 * REST client for the internal API of the Parcel service ({@code /internal/parcels/**}, protected by the shared
 * {@code X-Internal-Token}). Parcel is the source of truth for parcels: when it cannot be reached the calls fail
 * with a clear error instead of answering with made-up data.
 */
@Component
public class ParcelClient {

    private static final Logger log = LoggerFactory.getLogger(ParcelClient.class);
    private static final ObjectMapper ERROR_MAPPER = new ObjectMapper();

    private static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";
    /** Parcel statuses from which a parcel can be handed to a courier. */
    private static final List<String> WAITING_STATUSES = List.of("CREATED", "RESCHEDULED");
    private static final Comparator<UnassignedParcel> OLDEST_FIRST = Comparator.comparing(
            UnassignedParcel::createdAt, Comparator.nullsLast(Comparator.naturalOrder()));

    private final RestTemplate restTemplate;
    private final String baseUrl;
    private final String internalToken;

    @Autowired
    public ParcelClient(RestTemplateBuilder builder, AppProperties properties) {
        this(builder
                .setConnectTimeout(Duration.ofSeconds(3))
                .setReadTimeout(Duration.ofSeconds(3))
                .build(), properties);
    }

    ParcelClient(RestTemplate restTemplate, AppProperties properties) {
        this.restTemplate = restTemplate;
        AppProperties.Integration integration = properties.integration();
        this.baseUrl = integration != null && integration.parcelServiceUrl() != null
                ? integration.parcelServiceUrl()
                : "http://parcel:8080";
        this.internalToken = integration != null ? integration.internalToken() : null;
        if (!StringUtils.hasText(internalToken)) {
            log.warn("INTERNAL_API_TOKEN is not set: the Parcel service will reject every internal call of Dispatch");
        }
    }

    /** Parcels that wait for a courier (CREATED and RESCHEDULED), oldest first. */
    public List<UnassignedParcel> getAwaitingParcels() {
        List<UnassignedParcel> parcels = new ArrayList<>();
        for (String status : WAITING_STATUSES) {
            parcels.addAll(fetchByStatus(status));
        }
        parcels.sort(OLDEST_FIRST);
        return parcels;
    }

    public List<UnassignedParcel> getUnassignedParcels(String zone, String size, int page, int limit) {
        return filterAndPage(getAwaitingParcels(), zone, size, page, limit);
    }

    /**
     * Writes an assignment back to the Parcel service ({@code PATCH /internal/parcels/{id}/status}) so that the
     * parcel moves to ASSIGNED and the courier can update it. Repeating the call for the same courier is harmless.
     */
    public void assignCourier(UUID parcelId, UUID courierId) {
        HttpHeaders headers = headers();
        headers.setContentType(MediaType.APPLICATION_JSON);
        AssignmentUpdate body = new AssignmentUpdate(courierId.toString(), "ASSIGNED", "DISPATCH");
        try {
            restTemplate.exchange(baseUrl + "/internal/parcels/{parcelId}/status", HttpMethod.PATCH,
                    new HttpEntity<>(body, headers), Void.class, parcelId);
        } catch (HttpClientErrorException ex) {
            int status = ex.getStatusCode().value();
            if (status == 404) {
                throw new NotFoundException("Parcel " + parcelId + " was not found in the Parcel service");
            }
            if (status == 409) {
                throw conflict(parcelId, ex);
            }
            throw translate("assign parcel " + parcelId, ex);
        } catch (RestClientException ex) {
            throw translate("assign parcel " + parcelId, ex);
        }
    }

    private List<UnassignedParcel> fetchByStatus(String status) {
        try {
            List<UnassignedParcel> body = restTemplate.exchange(baseUrl + "/internal/parcels?status={status}",
                    HttpMethod.GET, new HttpEntity<>(headers()),
                    new ParameterizedTypeReference<List<UnassignedParcel>>() { }, status).getBody();
            return body != null ? body : List.of();
        } catch (RestClientException ex) {
            throw translate("list " + status + " parcels", ex);
        }
    }

    private HttpHeaders headers() {
        HttpHeaders headers = new HttpHeaders();
        if (StringUtils.hasText(internalToken)) {
            headers.set(INTERNAL_TOKEN_HEADER, internalToken);
        }
        headers.set(CorrelationIdFilter.HEADER, CorrelationIdFilter.currentOrNew());
        return headers;
    }

    private ConflictException conflict(UUID parcelId, HttpClientErrorException ex) {
        if ("COURIER_MISMATCH".equals(upstreamCode(ex))) {
            return new ConflictException(ErrorCode.PARCEL_ALREADY_ASSIGNED,
                    "Parcel " + parcelId + " is already assigned to another courier in the Parcel service");
        }
        return new ConflictException(ErrorCode.INVALID_STATE,
                "Parcel " + parcelId + " is not waiting for a courier (its current status does not allow an assignment)");
    }

    private RuntimeException translate(String action, RestClientException ex) {
        if (ex instanceof HttpClientErrorException client) {
            log.error("Parcel service rejected the request to {} with HTTP {} ({})", action,
                    client.getStatusCode().value(), upstreamCode(client));
            return new BadGatewayException("The Parcel service rejected the request (HTTP "
                    + client.getStatusCode().value() + "); check the internal token configuration");
        }
        if (ex instanceof HttpServerErrorException server) {
            log.warn("Parcel service failed to {} with HTTP {}", action, server.getStatusCode().value());
            return new ServiceUnavailableException("The Parcel service failed (HTTP "
                    + server.getStatusCode().value() + "). Try again shortly");
        }
        if (ex instanceof ResourceAccessException) {
            log.warn("Parcel service is not reachable at {} to {}: {}", baseUrl, action, ex.getMessage());
            return new ServiceUnavailableException("The Parcel service is not reachable. Try again shortly");
        }
        log.error("Parcel service sent an unusable response to {}: {}", action, ex.getMessage());
        return new BadGatewayException("The Parcel service sent a response Dispatch cannot read");
    }

    /** Only the machine code of Parcel's standard error body is used, never its message. */
    private static String upstreamCode(HttpClientErrorException ex) {
        String body = ex.getResponseBodyAsString();
        if (body.isBlank() || body.length() > 65536) {
            return "UNKNOWN";
        }
        try {
            JsonNode code = ERROR_MAPPER.readTree(body).get("code");
            return code != null && code.isTextual() && code.asText().matches("[A-Z_]{1,64}") ? code.asText() : "UNKNOWN";
        } catch (IOException ignored) {
            return "UNKNOWN";
        }
    }

    private List<UnassignedParcel> filterAndPage(List<UnassignedParcel> list, String zone, String size, int page, int limit) {
        return list.stream()
                .filter(p -> zone == null || zone.isBlank() || (p.pickupZone() != null && p.pickupZone().toString().equalsIgnoreCase(zone))
                        || (p.pickupArea() != null && p.pickupArea().toLowerCase().contains(zone.toLowerCase())))
                .filter(p -> size == null || size.isBlank() || (p.size() != null && p.size().equalsIgnoreCase(size)))
                .sorted(OLDEST_FIRST)
                .skip((long) Math.max(0, page) * Math.max(1, limit))
                .limit(Math.max(1, limit))
                .toList();
    }

    record AssignmentUpdate(String courierId, String status, String source) {
    }
}
