package lk.swiftdrop.parcel.pricing;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import lk.swiftdrop.parcel.common.CorrelationIdFilter;
import lk.swiftdrop.parcel.common.ErrorCode;
import lk.swiftdrop.parcel.common.NotFoundException;
import lk.swiftdrop.parcel.common.ServiceUnavailableException;
import lk.swiftdrop.parcel.common.UnprocessableException;
import lk.swiftdrop.parcel.config.AppProperties;
import lk.swiftdrop.parcel.security.InternalTokenFilter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

@Component
public class HttpPricingClient implements PricingClient {

    private static final Logger log = LoggerFactory.getLogger(HttpPricingClient.class);

    private static final int MAX_REASON_LENGTH = 200;

    private final RestClient restClient;
    private final String internalToken;

    @Autowired
    public HttpPricingClient(AppProperties properties) {
        this(buildRestClient(properties.pricing()), properties.security().internalToken());
    }

    HttpPricingClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    private static RestClient buildRestClient(AppProperties.Pricing pricing) {
        var requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Duration.ofMillis(pricing.connectTimeoutMs()));
        requestFactory.setReadTimeout(Duration.ofMillis(pricing.readTimeoutMs()));

        return RestClient.builder()
                .baseUrl(pricing.baseUrl())
                .requestFactory(requestFactory)
                .build();
    }

    @Override
    public PricingSnapshot acceptQuote(UUID quoteId, UUID parcelId, BookingTerms booking) {
        if (quoteId == null || parcelId == null) {
            throw new UnprocessableException(ErrorCode.INVALID_QUOTE,
                    "A valid quoteId is required to confirm booking pricing");
        }
        Objects.requireNonNull(booking, "booking");

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("parcelId", parcelId.toString());
        if (booking.owner() != null) {
            body.put("requestedBy", booking.owner());
        }
        body.put("weightKg", booking.weightKg());
        body.put("sizeClass", booking.size().name());
        body.put("deliveryType", booking.deliveryType().name());

        try {
            JsonNode answer = restClient.post()
                    .uri("/internal/quotes/{quoteId}/accept", quoteId)
                    .header(InternalTokenFilter.HEADER, internalToken)
                    .header(CorrelationIdFilter.HEADER, CorrelationIdFilter.currentOrNew())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(JsonNode.class);

            if (answer == null) {
                throw new ServiceUnavailableException(ErrorCode.PRICING_SERVICE_UNAVAILABLE,
                        "Pricing service returned empty response");
            }

            JsonNode amounts = answer.path("pricing");
            BigDecimal base = decimal(amounts, "baseAmount");
            BigDecimal weight = decimal(amounts, "weightAmount");
            BigDecimal size = decimal(amounts, "sizeAmount");
            BigDecimal express = decimal(amounts, "expressAmount");
            BigDecimal discount = decimal(amounts, "discountAmount");
            BigDecimal total = decimal(amounts, "totalAmount");
            String currency = answer.path("currency").asText("LKR");

            return PricingSnapshot.of(quoteId, base, weight, size, express, discount, total, currency,
                    uuid(answer, "originZoneId"), uuid(answer, "destinationZoneId"));
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            log.warn("Pricing quote acceptance failed with HTTP {}: {}", status, e.getMessage());
            if (status == 404) {
                throw new NotFoundException(ErrorCode.NOT_FOUND, "Pricing quote not found: " + quoteId);
            }
            if (status == 410) {
                throw new UnprocessableException(ErrorCode.QUOTE_EXPIRED,
                        "Pricing quote has expired; request a new estimate");
            }
            if (status == 422 || status == 400 || status == 409) {
                throw new UnprocessableException(ErrorCode.INVALID_QUOTE, reason(e,
                        "Pricing quote is expired, invalid, or already accepted"));
            }
            throw new ServiceUnavailableException(ErrorCode.PRICING_SERVICE_UNAVAILABLE,
                    "Pricing service is currently unavailable");
        } catch (RestClientException e) {
            log.warn("Pricing service call failed: {}", e.getMessage());
            throw new ServiceUnavailableException(ErrorCode.PRICING_SERVICE_UNAVAILABLE,
                    "Pricing service could not be reached");
        }
    }

    @Override
    public UUID createQuote(BookingTerms booking) {
        Objects.requireNonNull(booking, "booking");
        if (booking.owner() == null) {
            throw new IllegalArgumentException("A quote needs an owner");
        }

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("originZone", booking.pickupCity());
        body.put("destinationZone", booking.dropoffCity());
        body.put("weightKg", booking.weightKg());
        body.put("sizeClass", booking.size().name());
        body.put("deliveryType", booking.deliveryType().name());
        body.put("requestedBy", booking.owner());

        try {
            JsonNode answer = restClient.post()
                    .uri("/internal/quotes")
                    .header(InternalTokenFilter.HEADER, internalToken)
                    .header(CorrelationIdFilter.HEADER, CorrelationIdFilter.currentOrNew())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(JsonNode.class);

            UUID quoteId = answer == null ? null : uuid(answer, "quoteId");
            if (quoteId == null) {
                throw new ServiceUnavailableException(ErrorCode.PRICING_SERVICE_UNAVAILABLE,
                        "Pricing service returned no usable quote");
            }
            return quoteId;
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            log.warn("Pricing quote request failed with HTTP {}: {}", status, e.getMessage());
            if (status == 400 || status == 422) {
                throw new UnprocessableException(ErrorCode.INVALID_QUOTE,
                        "This booking cannot be priced: " + reason(e, "no price is available for this route"));
            }
            throw new ServiceUnavailableException(ErrorCode.PRICING_SERVICE_UNAVAILABLE,
                    "Pricing service is currently unavailable");
        } catch (RestClientException e) {
            log.warn("Pricing service call failed: {}", e.getMessage());
            throw new ServiceUnavailableException(ErrorCode.PRICING_SERVICE_UNAVAILABLE,
                    "Pricing service could not be reached");
        }
    }

    /**
     * The {@code message} of Pricing's JSON error body (safe to show: Pricing writes it for users), followed by the
     * first invalid field when it names one, stripped of control characters and shortened; the fallback when there
     * is none.
     */
    private static String reason(RestClientResponseException e, String fallback) {
        try {
            JsonNode body = e.getResponseBodyAs(JsonNode.class);
            JsonNode message = body == null ? null : body.path("message");
            if (message != null && message.isTextual()) {
                String text = message.asText();
                JsonNode detail = body.path("details").path(0);
                if (detail.path("field").isTextual() && detail.path("message").isTextual()) {
                    text += " (" + detail.path("field").asText() + " " + detail.path("message").asText() + ")";
                }
                text = text.replaceAll("\\p{Cc}+", " ").trim();
                if (!text.isEmpty()) {
                    return text.length() > MAX_REASON_LENGTH ? text.substring(0, MAX_REASON_LENGTH) : text;
                }
            }
        } catch (RestClientException notJson) {
            // the body is not worth reporting
        }
        return fallback;
    }

    private static UUID uuid(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || !value.isTextual()) {
            return null;
        }
        try {
            return UUID.fromString(value.asText().trim());
        } catch (IllegalArgumentException notAnId) {
            return null;
        }
    }

    private static BigDecimal decimal(JsonNode node, String field) {
        JsonNode val = node.get(field);
        if (val == null || val.isNull()) {
            return BigDecimal.ZERO;
        }
        return val.isNumber() ? val.decimalValue() : new BigDecimal(val.asText("0.00"));
    }
}
