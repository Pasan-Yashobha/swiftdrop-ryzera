package lk.swiftdrop.parcel.pricing;

import java.math.BigDecimal;
import java.util.UUID;
import lk.swiftdrop.parcel.common.CorrelationIdFilter;
import lk.swiftdrop.parcel.common.ErrorCode;
import lk.swiftdrop.parcel.common.NotFoundException;
import lk.swiftdrop.parcel.common.ServiceUnavailableException;
import lk.swiftdrop.parcel.common.UnprocessableException;
import lk.swiftdrop.parcel.config.AppProperties;
import lk.swiftdrop.parcel.parcel.DeliveryType;
import lk.swiftdrop.parcel.parcel.ParcelSize;
import lk.swiftdrop.parcel.security.InternalTokenFilter;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class HttpPricingClientTest {

    private static final String BASE_URL = "http://pricing-service";
    private static final String INTERNAL_TOKEN = "test-internal-token-xyz";
    private static final BookingTerms TERMS = new BookingTerms("cust-1", "Colombo", "Kandy",
            new BigDecimal("2.50"), ParcelSize.MEDIUM, DeliveryType.STANDARD);

    private MockRestServiceServer mockServer;
    private HttpPricingClient pricingClient;

    @BeforeEach
    void setUp() {
        RestClient.Builder restClientBuilder = RestClient.builder().baseUrl(BASE_URL);
        mockServer = MockRestServiceServer.bindTo(restClientBuilder).build();
        pricingClient = new HttpPricingClient(restClientBuilder.build(), INTERNAL_TOKEN);
    }

    @Test
    @DisplayName("Should cover AppProperties constructor creation")
    void testConstructorWithAppProperties() {
        AppProperties properties = new AppProperties(
                new AppProperties.Security(INTERNAL_TOKEN, "", "", ""),
                new AppProperties.Pricing(BASE_URL, 1000, 2000),
                new AppProperties.Rabbit("swiftdrop.events", "swiftdrop.dlx", 1000L, 5000)
        );
        HttpPricingClient client = new HttpPricingClient(properties);
        assertThat(client).isNotNull();
    }

    @Test
    @DisplayName("Should throw UnprocessableException when quoteId or parcelId is null")
    void testAcceptQuoteNullThrowsUnprocessable() {
        UUID validId = UUID.randomUUID();

        assertThatThrownBy(() -> pricingClient.acceptQuote(null, validId, TERMS))
                .isInstanceOf(UnprocessableException.class)
                .satisfies(ex -> {
                    UnprocessableException ue = (UnprocessableException) ex;
                    assertThat(ue.getCode()).isEqualTo(ErrorCode.INVALID_QUOTE);
                });

        assertThatThrownBy(() -> pricingClient.acceptQuote(validId, null, TERMS))
                .isInstanceOf(UnprocessableException.class)
                .satisfies(ex -> {
                    UnprocessableException ue = (UnprocessableException) ex;
                    assertThat(ue.getCode()).isEqualTo(ErrorCode.INVALID_QUOTE);
                });

        assertThatThrownBy(() -> pricingClient.acceptQuote(null, null, TERMS))
                .isInstanceOf(UnprocessableException.class)
                .satisfies(ex -> {
                    UnprocessableException ue = (UnprocessableException) ex;
                    assertThat(ue.getCode()).isEqualTo(ErrorCode.INVALID_QUOTE);
                });
    }

    @Test
    @DisplayName("Should accept quote successfully, verify headers, request body parcelId, and parse pricing breakdown")
    void testSuccessfulQuoteAcceptance() {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        String jsonResponse = """
                {
                  "quoteId": "%s",
                  "parcelId": "%s",
                  "status": "ACCEPTED",
                  "currency": "LKR",
                  "pricing": {
                    "baseAmount": 250.00,
                    "weightAmount": 120.50,
                    "sizeAmount": 50.00,
                    "expressAmount": 100.00,
                    "discountAmount": 25.00,
                    "totalAmount": 495.50
                  }
                }
                """.formatted(quoteId, parcelId);

        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header(InternalTokenFilter.HEADER, INTERNAL_TOKEN))
                .andExpect(header(CorrelationIdFilter.HEADER, Matchers.notNullValue(String.class)))
                .andExpect(header("Content-Type", MediaType.APPLICATION_JSON_VALUE))
                .andExpect(jsonPath("$.parcelId").value(parcelId.toString()))
                .andRespond(withSuccess(jsonResponse, MediaType.APPLICATION_JSON));

        PricingSnapshot snapshot = pricingClient.acceptQuote(quoteId, parcelId, TERMS);

        mockServer.verify();
        assertThat(snapshot).isNotNull();
        assertThat(snapshot.quoteId()).isEqualTo(quoteId);
        assertThat(snapshot.baseAmount()).isEqualByComparingTo("250.00");
        assertThat(snapshot.weightAmount()).isEqualByComparingTo("120.50");
        assertThat(snapshot.sizeAmount()).isEqualByComparingTo("50.00");
        assertThat(snapshot.expressAmount()).isEqualByComparingTo("100.00");
        assertThat(snapshot.discountAmount()).isEqualByComparingTo("25.00");
        assertThat(snapshot.totalAmount()).isEqualByComparingTo("495.50");
        assertThat(snapshot.currency()).isEqualTo("LKR");
    }

    @Test
    @DisplayName("Should parse string amounts and handle missing breakdown fields gracefully")
    void testParsesStringAmountsAndMissingFields() {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        String jsonResponse = """
                {
                  "quoteId": "%s",
                  "parcelId": "%s",
                  "pricing": {
                    "baseAmount": "300.00",
                    "totalAmount": "300.00"
                  }
                }
                """.formatted(quoteId, parcelId);

        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(jsonPath("$.parcelId").value(parcelId.toString()))
                .andRespond(withSuccess(jsonResponse, MediaType.APPLICATION_JSON));

        PricingSnapshot snapshot = pricingClient.acceptQuote(quoteId, parcelId, TERMS);

        mockServer.verify();
        assertThat(snapshot.baseAmount()).isEqualByComparingTo("300.00");
        assertThat(snapshot.weightAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.sizeAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.expressAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.discountAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.totalAmount()).isEqualByComparingTo("300.00");
        assertThat(snapshot.currency()).isEqualTo("LKR");
    }

    @Test
    @DisplayName("Should map HTTP 404 to NotFoundException")
    void testHttp404ThrowsNotFoundException() {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND));

        assertThatThrownBy(() -> pricingClient.acceptQuote(quoteId, parcelId, TERMS))
                .isInstanceOf(NotFoundException.class)
                .satisfies(ex -> assertThat(((NotFoundException) ex).getCode()).isEqualTo(ErrorCode.NOT_FOUND));

        mockServer.verify();
    }

    @Test
    @DisplayName("Should map HTTP 410 to UnprocessableException with QUOTE_EXPIRED")
    void testHttp410ThrowsQuoteExpired() {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andRespond(withStatus(HttpStatus.GONE));

        assertThatThrownBy(() -> pricingClient.acceptQuote(quoteId, parcelId, TERMS))
                .isInstanceOf(UnprocessableException.class)
                .satisfies(ex -> {
                    UnprocessableException ue = (UnprocessableException) ex;
                    assertThat(ue.getCode()).isEqualTo(ErrorCode.QUOTE_EXPIRED);
                });

        mockServer.verify();
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 409, 422})
    @DisplayName("Should map HTTP 400, 409, and 422 to UnprocessableException")
    void testClientErrorsThrowUnprocessable(int statusCode) {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andRespond(withStatus(HttpStatus.valueOf(statusCode)));

        assertThatThrownBy(() -> pricingClient.acceptQuote(quoteId, parcelId, TERMS))
                .isInstanceOf(UnprocessableException.class)
                .satisfies(ex -> assertThat(((UnprocessableException) ex).getCode()).isEqualTo(ErrorCode.INVALID_QUOTE));

        mockServer.verify();
    }

    @ParameterizedTest
    @ValueSource(ints = {401, 403, 500, 502, 503, 504})
    @DisplayName("Should map HTTP 401, 403, and 5xx to ServiceUnavailableException")
    void testServerAndAuthErrorsThrowServiceUnavailable(int statusCode) {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andRespond(withStatus(HttpStatus.valueOf(statusCode)));

        assertThatThrownBy(() -> pricingClient.acceptQuote(quoteId, parcelId, TERMS))
                .isInstanceOf(ServiceUnavailableException.class)
                .satisfies(ex -> assertThat(((ServiceUnavailableException) ex).getCode()).isEqualTo(ErrorCode.PRICING_SERVICE_UNAVAILABLE));

        mockServer.verify();
    }

    @Test
    @DisplayName("Should throw ServiceUnavailableException when response body is null/empty")
    void testEmptyResponseBodyThrowsServiceUnavailable() {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andRespond(withSuccess("", MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> pricingClient.acceptQuote(quoteId, parcelId, TERMS))
                .isInstanceOf(ServiceUnavailableException.class)
                .satisfies(ex -> assertThat(((ServiceUnavailableException) ex).getCode()).isEqualTo(ErrorCode.PRICING_SERVICE_UNAVAILABLE));

        mockServer.verify();
    }

    @Test
    @DisplayName("Should throw ServiceUnavailableException when pricing service is unreachable or network times out")
    void testUnreachableHostThrowsServiceUnavailable() {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andRespond(request -> {
                    throw new ResourceAccessException("Connection timed out");
                });

        assertThatThrownBy(() -> pricingClient.acceptQuote(quoteId, parcelId, TERMS))
                .isInstanceOf(ServiceUnavailableException.class)
                .satisfies(ex -> assertThat(((ServiceUnavailableException) ex).getCode()).isEqualTo(ErrorCode.PRICING_SERVICE_UNAVAILABLE));

        mockServer.verify();
    }

    @Test
    @DisplayName("Accepting sends what is booked (owner, weight, size, delivery type) so Pricing can check the quote, and reads the zone ids")
    void testAcceptQuoteSendsTheBookingAndReadsTheZones() {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        UUID pickupZone = UUID.randomUUID();
        UUID dropoffZone = UUID.randomUUID();
        String jsonResponse = """
                { "quoteId": "%s", "parcelId": "%s", "currency": "LKR",
                  "pricing": { "baseAmount": 300.00, "weightAmount": 250.00, "sizeAmount": 50.00,
                               "expressAmount": 0.00, "discountAmount": 0.00, "totalAmount": 600.00 },
                  "originZoneId": "%s", "destinationZoneId": "%s", "weightKg": 2.500, "sizeClass": "MEDIUM" }
                """.formatted(quoteId, parcelId, pickupZone, dropoffZone);

        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(jsonPath("$.parcelId").value(parcelId.toString()))
                .andExpect(jsonPath("$.requestedBy").value("cust-1"))
                .andExpect(jsonPath("$.weightKg").value(2.5))
                .andExpect(jsonPath("$.sizeClass").value("MEDIUM"))
                .andExpect(jsonPath("$.deliveryType").value("STANDARD"))
                .andRespond(withSuccess(jsonResponse, MediaType.APPLICATION_JSON));

        PricingSnapshot snapshot = pricingClient.acceptQuote(quoteId, parcelId, TERMS);

        mockServer.verify();
        assertThat(snapshot.originZoneId()).isEqualTo(pickupZone);
        assertThat(snapshot.destinationZoneId()).isEqualTo(dropoffZone);
        assertThat(snapshot.totalAmount()).isEqualByComparingTo("600.00");
    }

    @Test
    @DisplayName("A booking without an owner sends no requestedBy; missing or invalid zone ids are read as unknown")
    void testAcceptQuoteWithoutOwnerAndWithoutZones() {
        UUID quoteId = UUID.randomUUID();
        UUID parcelId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andExpect(jsonPath("$.requestedBy").doesNotExist())
                .andExpect(jsonPath("$.weightKg").value(2.5))
                .andRespond(withSuccess("{\"currency\":\"LKR\",\"pricing\":{\"totalAmount\":10},"
                        + "\"originZoneId\":\"not-a-uuid\",\"destinationZoneId\":5}", MediaType.APPLICATION_JSON));

        PricingSnapshot snapshot = pricingClient.acceptQuote(quoteId, parcelId, TERMS.withoutOwner());

        mockServer.verify();
        assertThat(snapshot.originZoneId()).isNull();
        assertThat(snapshot.destinationZoneId()).isNull();
    }

    @Test
    @DisplayName("The reason Pricing gives for refusing a booking is passed on, cleaned and shortened")
    void testAcceptQuoteRefusalPassesOnPricingsReason() {
        UUID quoteId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes/" + quoteId + "/accept"))
                .andRespond(withStatus(HttpStatus.UNPROCESSABLE_ENTITY).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":\"UNPROCESSABLE_ENTITY\",\"message\":\"The booked weight differs from the "
                                + "quoted weight; request a new estimate\"}"));

        assertThatThrownBy(() -> pricingClient.acceptQuote(quoteId, UUID.randomUUID(), TERMS))
                .isInstanceOf(UnprocessableException.class)
                .hasMessage("The booked weight differs from the quoted weight; request a new estimate")
                .satisfies(ex -> assertThat(((UnprocessableException) ex).getCode()).isEqualTo(ErrorCode.INVALID_QUOTE));

        mockServer.verify();
    }

    @Test
    @DisplayName("Asking for a quote sends the booking's cities, weight, size, type and owner and returns the quote id")
    void testCreateQuote() {
        UUID quoteId = UUID.randomUUID();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header(InternalTokenFilter.HEADER, INTERNAL_TOKEN))
                .andExpect(header(CorrelationIdFilter.HEADER, Matchers.notNullValue(String.class)))
                .andExpect(header("Content-Type", MediaType.APPLICATION_JSON_VALUE))
                .andExpect(jsonPath("$.originZone").value("Colombo"))
                .andExpect(jsonPath("$.destinationZone").value("Kandy"))
                .andExpect(jsonPath("$.weightKg").value(2.5))
                .andExpect(jsonPath("$.sizeClass").value("MEDIUM"))
                .andExpect(jsonPath("$.deliveryType").value("STANDARD"))
                .andExpect(jsonPath("$.requestedBy").value("cust-1"))
                .andRespond(withSuccess("{\"quoteId\":\"" + quoteId + "\",\"currency\":\"LKR\"}",
                        MediaType.APPLICATION_JSON));

        assertThat(pricingClient.createQuote(TERMS)).isEqualTo(quoteId);

        mockServer.verify();
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 422})
    @DisplayName("A booking Pricing cannot price (400, 422) is an UnprocessableException with Pricing's reason")
    void testCreateQuoteThatCannotBePriced(int statusCode) {
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes"))
                .andRespond(withStatus(HttpStatus.valueOf(statusCode)).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"message\":\"No active rate card covers this route today\"}"));

        assertThatThrownBy(() -> pricingClient.createQuote(TERMS))
                .isInstanceOf(UnprocessableException.class)
                .hasMessage("This booking cannot be priced: No active rate card covers this route today")
                .satisfies(ex -> assertThat(((UnprocessableException) ex).getCode()).isEqualTo(ErrorCode.INVALID_QUOTE));

        mockServer.verify();
    }

    @Test
    @DisplayName("An invalid field Pricing names is part of the reason, e.g. a weight over its limit")
    void testCreateQuoteRefusalNamesTheInvalidField() {
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes"))
                .andRespond(withStatus(HttpStatus.BAD_REQUEST).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":\"VALIDATION_FAILED\",\"message\":\"Some fields are not valid.\","
                                + "\"details\":[{\"field\":\"weightKg\",\"message\":\"must be less than or equal to 20\"}]}"));

        assertThatThrownBy(() -> pricingClient.createQuote(TERMS))
                .isInstanceOf(UnprocessableException.class)
                .hasMessage("This booking cannot be priced: Some fields are not valid. "
                        + "(weightKg must be less than or equal to 20)");
    }

    @Test
    @DisplayName("A refusal without a readable reason still says that the booking cannot be priced")
    void testCreateQuoteRefusalWithoutReason() {
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes"))
                .andRespond(withStatus(HttpStatus.BAD_REQUEST));

        assertThatThrownBy(() -> pricingClient.createQuote(TERMS))
                .isInstanceOf(UnprocessableException.class)
                .hasMessage("This booking cannot be priced: no price is available for this route");
    }

    @ParameterizedTest
    @ValueSource(ints = {401, 403, 404, 500, 503})
    @DisplayName("Asking for a quote fails as unavailable on authentication, missing endpoint and server errors")
    void testCreateQuoteServerAndAuthErrors(int statusCode) {
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes"))
                .andRespond(withStatus(HttpStatus.valueOf(statusCode)));

        assertThatThrownBy(() -> pricingClient.createQuote(TERMS))
                .isInstanceOf(ServiceUnavailableException.class)
                .satisfies(ex -> assertThat(((ServiceUnavailableException) ex).getCode())
                        .isEqualTo(ErrorCode.PRICING_SERVICE_UNAVAILABLE));
    }

    @Test
    @DisplayName("An unreachable Pricing service or an answer without a usable quote id is unavailable")
    void testCreateQuoteUnreachableOrUnusableAnswer() {
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes"))
                .andRespond(request -> {
                    throw new ResourceAccessException("Connection timed out");
                });
        assertThatThrownBy(() -> pricingClient.createQuote(TERMS)).isInstanceOf(ServiceUnavailableException.class);

        for (String body : new String[] {"{}", "{\"quoteId\":\"nope\"}", "{\"quoteId\":7}"}) {
            mockServer.reset();
            mockServer.expect(requestTo(BASE_URL + "/internal/quotes"))
                    .andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
            assertThatThrownBy(() -> pricingClient.createQuote(TERMS))
                    .isInstanceOf(ServiceUnavailableException.class);
        }
        mockServer.reset();
        mockServer.expect(requestTo(BASE_URL + "/internal/quotes")).andRespond(withSuccess("", MediaType.APPLICATION_JSON));
        assertThatThrownBy(() -> pricingClient.createQuote(TERMS)).isInstanceOf(ServiceUnavailableException.class);
    }

    @Test
    @DisplayName("A quote cannot be asked for without an owner")
    void testCreateQuoteNeedsAnOwner() {
        assertThatThrownBy(() -> pricingClient.createQuote(TERMS.withoutOwner()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("Should handle null fields in PricingSnapshot.of and default to zero and LKR")
    void testPricingSnapshotOfWithNulls() {
        PricingSnapshot snapshot = PricingSnapshot.of(null, null, null, null, null, null, null, null);
        assertThat(snapshot.quoteId()).isNull();
        assertThat(snapshot.baseAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.weightAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.sizeAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.expressAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.discountAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.totalAmount()).isEqualTo(BigDecimal.ZERO);
        assertThat(snapshot.currency()).isEqualTo("LKR");
    }
}
