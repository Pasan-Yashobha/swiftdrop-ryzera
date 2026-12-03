package lk.swiftdrop.parcel.parcel;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import lk.swiftdrop.parcel.common.ErrorCode;
import lk.swiftdrop.parcel.common.UnprocessableException;
import lk.swiftdrop.parcel.event.OutboxEvent;
import lk.swiftdrop.parcel.event.OutboxRepository;
import lk.swiftdrop.parcel.idempotency.IdempotencyRecord;
import lk.swiftdrop.parcel.idempotency.IdempotencyRepository;
import lk.swiftdrop.parcel.pricing.BookingTerms;
import lk.swiftdrop.parcel.pricing.PricingClient;
import lk.swiftdrop.parcel.pricing.PricingSnapshot;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * The internal API as the other services call it: through the real security chain, the real service and a real
 * database (H2 in PostgreSQL mode), with Pricing and the broker as the only mocks. The bodies are those the Merchant
 * service (booking), the Dispatch service (assignment) and the Courier service (status) send, and the answers are
 * pinned field by field because their consumers read them by name.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class InternalApiContractTest {

    private static final String TOKEN = "test_internal_token";
    private static final UUID MERCHANT_ID = UUID.fromString("5f1a7a0e-23c4-4c52-8a61-6a2f8d9c4e01");
    private static final UUID PICKUP_ZONE = UUID.fromString("a1a1a1a1-0000-4000-8000-000000000001");
    private static final UUID DROPOFF_ZONE = UUID.fromString("a1a1a1a1-0000-4000-8000-000000000002");
    private static final String COURIER_A = "7b1c2d3e-4f50-4a61-8b72-9c0d1e2f3a4b";
    private static final String COURIER_B = "0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a";

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private ParcelRepository parcels;
    @Autowired private ParcelStatusHistoryRepository history;
    @Autowired private OutboxRepository outbox;
    @Autowired private IdempotencyRepository idempotency;

    @MockBean private PricingClient pricingClient;
    @MockBean private RabbitTemplate rabbitTemplate;

    @BeforeEach
    @AfterEach
    void cleanState() {
        reset(pricingClient, rabbitTemplate);
        doAnswer(invocation -> {
            ((CorrelationData) invocation.getArgument(3)).getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(rabbitTemplate).send(any(), any(), any(Message.class), any(CorrelationData.class));
        idempotency.deleteAll();
        outbox.deleteAll();
        history.deleteAll();
        parcels.deleteAll();
    }

    private static PricingSnapshot priced(UUID quoteId) {
        return PricingSnapshot.of(quoteId, new BigDecimal("300.00"), new BigDecimal("100.00"),
                new BigDecimal("50.00"), BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("450.00"), "LKR",
                PICKUP_ZONE, DROPOFF_ZONE);
    }

    private static MockHttpServletRequestBuilder internal(MockHttpServletRequestBuilder request) {
        return request.header("X-Internal-Token", TOKEN);
    }

    private ResultActions bookAsMerchant(String key) throws Exception {
        return mockMvc.perform(internal(post("/internal/parcels")).header("Idempotency-Key", key)
                .contentType(MediaType.APPLICATION_JSON).content(MerchantPayload.JSON));
    }

    private UUID savedParcel(ParcelStatus status, String courierId) {
        UUID id = UUID.randomUUID();
        Parcel parcel = Parcel.create(id, "SD26" + id.toString().substring(0, 6).toUpperCase(), "cust-1", null,
                "Recipient", "+94770000000", null, "1 Pickup Rd", "Colombo", "00100", "2 Dropoff Rd", "Kandy",
                "20000", new BigDecimal("1.50"), ParcelSize.SMALL, "Gift", DeliveryType.STANDARD, null,
                priced(UUID.randomUUID()), Instant.parse("2026-11-17T12:00:00Z"));
        if (status != ParcelStatus.CREATED) {
            parcel.updateStatus(status, courierId, null, null, null, Instant.parse("2026-11-17T12:05:00Z"));
        }
        parcels.save(parcel);
        history.save(new ParcelStatusHistory(UUID.randomUUID(), id, 1, null, "CREATED", "cust-1", "CUSTOMER",
                "Parcel created by customer", Instant.parse("2026-11-17T12:00:00Z")));
        return id;
    }

    private JsonNode json(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString());
    }

    private static List<String> fields(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    private List<String> publishedTypes() {
        return outbox.findAll().stream().map(OutboxEvent::getEventType).sorted().toList();
    }

    // ---- H-03: the Merchant service books without a quote ----

    @Test
    @DisplayName("The payload of the Merchant service (no quoteId) is booked: Parcel prices it for the merchant itself")
    void merchantPayloadWithoutQuoteIdIsBooked() throws Exception {
        UUID quoteId = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();
        when(pricingClient.createQuote(any(BookingTerms.class))).thenReturn(quoteId);
        when(pricingClient.acceptQuote(eq(quoteId), any(UUID.class), any(BookingTerms.class)))
                .thenReturn(priced(quoteId));

        JsonNode booked = json(bookAsMerchant(orderId.toString()).andExpect(status().isCreated()));

        // What the Merchant service's HttpParcelClient requires of the answer
        assertThat(booked.path("parcelId").asText()).isNotBlank().hasSizeLessThanOrEqualTo(64);
        assertThat(booked.path("trackingNo").asText()).isNotBlank().hasSizeLessThanOrEqualTo(40);
        assertThat(booked.path("status").asText()).isEqualTo("CREATED");
        assertThat(booked.path("fee").path("currency").asText()).hasSize(3);
        assertThat(booked.path("fee").path("amount").isNumber()).isTrue();
        assertThat(booked.path("fee").path("amount").decimalValue()).isEqualByComparingTo("450.00");

        BookingTerms terms = new BookingTerms(MERCHANT_ID.toString(), "Colombo", "Kandy", new BigDecimal("2.50"),
                ParcelSize.SMALL, DeliveryType.STANDARD);
        verify(pricingClient).createQuote(terms);
        verify(pricingClient).acceptQuote(quoteId, UUID.fromString(booked.path("parcelId").asText()), terms);
        Parcel saved = parcels.findById(UUID.fromString(booked.path("parcelId").asText())).orElseThrow();
        assertThat(saved.getMerchantId()).isEqualTo(MERCHANT_ID);
        assertThat(saved.getCustomerId()).isNull();
        assertThat(saved.getQuoteId()).isEqualTo(quoteId);
        assertThat(saved.getTotalFee()).isEqualByComparingTo("450.00");
        assertThat(saved.getPickupZoneId()).isEqualTo(PICKUP_ZONE);
        assertThat(saved.getDropoffZoneId()).isEqualTo(DROPOFF_ZONE);
        assertThat(publishedTypes()).containsExactly("parcel.created");
    }

    @Test
    @DisplayName("The Merchant service repeating the booking with the order id as Idempotency-Key gets the same parcel")
    void merchantRetryWithTheSameKeyGetsTheSameParcel() throws Exception {
        UUID quoteId = UUID.randomUUID();
        String orderId = UUID.randomUUID().toString();
        when(pricingClient.createQuote(any(BookingTerms.class))).thenReturn(quoteId);
        when(pricingClient.acceptQuote(eq(quoteId), any(UUID.class), any(BookingTerms.class)))
                .thenReturn(priced(quoteId));

        JsonNode first = json(bookAsMerchant(orderId).andExpect(status().isCreated()));
        JsonNode retry = json(bookAsMerchant(orderId).andExpect(status().isCreated()));

        assertThat(retry).isEqualTo(first);
        assertThat(parcels.count()).isEqualTo(1);
        verify(pricingClient, times(1)).createQuote(any(BookingTerms.class));
        assertThat(publishedTypes()).containsExactly("parcel.created");
    }

    @Test
    @DisplayName("A booking Pricing cannot price is refused with 422 and its idempotency key is free for the retry")
    void unpriceableBookingIsRefusedAndTheKeyIsReleased() throws Exception {
        UUID quoteId = UUID.randomUUID();
        String orderId = UUID.randomUUID().toString();
        when(pricingClient.createQuote(any(BookingTerms.class)))
                .thenThrow(new UnprocessableException(ErrorCode.INVALID_QUOTE,
                        "This booking cannot be priced: Unknown or inactive delivery zone"))
                .thenReturn(quoteId);
        when(pricingClient.acceptQuote(eq(quoteId), any(UUID.class), any(BookingTerms.class)))
                .thenReturn(priced(quoteId));

        bookAsMerchant(orderId)
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("INVALID_QUOTE"))
                .andExpect(jsonPath("$.message").value(
                        "This booking cannot be priced: Unknown or inactive delivery zone"));

        assertThat(parcels.count()).isZero();
        assertThat(idempotency.findByIdempotencyKey(orderId)).isEmpty();
        bookAsMerchant(orderId).andExpect(status().isCreated());
        assertThat(parcels.count()).isEqualTo(1);
        assertThat(idempotency.findByIdempotencyKey(orderId).orElseThrow().getStatus())
                .isEqualTo(IdempotencyRecord.Status.COMPLETED);
    }

    @Test
    @DisplayName("A booking the database rejects does not leave its idempotency key IN_PROGRESS either")
    void bookingRejectedByTheDatabaseReleasesItsKey() throws Exception {
        UUID quoteId = UUID.randomUUID();
        String orderId = UUID.randomUUID().toString();
        PricingSnapshot tooLarge = PricingSnapshot.of(quoteId, new BigDecimal("300.00"), BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("99999999999.00"), "LKR");
        when(pricingClient.createQuote(any(BookingTerms.class))).thenReturn(quoteId);
        when(pricingClient.acceptQuote(eq(quoteId), any(UUID.class), any(BookingTerms.class)))
                .thenReturn(tooLarge, priced(quoteId));

        int firstAnswer = bookAsMerchant(orderId).andReturn().getResponse().getStatus();

        assertThat(firstAnswer).isGreaterThanOrEqualTo(400);
        assertThat(parcels.count()).isZero();
        assertThat(outbox.count()).isZero();
        assertThat(idempotency.findByIdempotencyKey(orderId)).isEmpty();
        bookAsMerchant(orderId).andExpect(status().isCreated());
    }

    // ---- H-04: the Dispatch service writes its assignment back ----

    private ResultActions patchStatus(UUID parcelId, String body) throws Exception {
        return mockMvc.perform(internal(patch("/internal/parcels/{id}/status", parcelId))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private static String dispatchBody(String courierId) {
        return "{\"courierId\":\"" + courierId + "\",\"status\":\"ASSIGNED\",\"source\":\"DISPATCH\"}";
    }

    private static String courierBody(String courierId, String status) {
        return "{\"status\":\"" + status + "\",\"courierId\":\"" + courierId + "\"}";
    }

    @Test
    @DisplayName("Dispatch assigns a CREATED parcel, repeats it, moves it to another courier; only that courier goes on")
    void dispatchAssignmentThenTheCourierFlow() throws Exception {
        UUID parcelId = savedParcel(ParcelStatus.CREATED, null);

        patchStatus(parcelId, dispatchBody(COURIER_A)).andExpect(status().isNoContent());
        Parcel assigned = parcels.findById(parcelId).orElseThrow();
        assertThat(assigned.getStatus()).isEqualTo(ParcelStatus.ASSIGNED);
        assertThat(assigned.getCourierId()).isEqualTo(COURIER_A);

        // the same assignment again changes nothing
        patchStatus(parcelId, dispatchBody(COURIER_A)).andExpect(status().isNoContent());
        assertThat(history.findByParcelIdOrderBySequenceNumberAsc(parcelId)).hasSize(2);

        // Dispatch reassigns
        patchStatus(parcelId, dispatchBody(COURIER_B)).andExpect(status().isNoContent());
        assertThat(parcels.findById(parcelId).orElseThrow().getCourierId()).isEqualTo(COURIER_B);
        List<ParcelStatusHistory> trail = history.findByParcelIdOrderBySequenceNumberAsc(parcelId);
        assertThat(trail).extracting(ParcelStatusHistory::getToStatus).containsExactly("CREATED", "ASSIGNED", "ASSIGNED");
        assertThat(trail).extracting(ParcelStatusHistory::getActorRole).containsExactly("CUSTOMER", "DISPATCH", "DISPATCH");

        // the previous courier is out, the new one delivers
        patchStatus(parcelId, courierBody(COURIER_A, "PICKED_UP"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("COURIER_MISMATCH"));
        patchStatus(parcelId, courierBody(COURIER_B, "PICKED_UP")).andExpect(status().isNoContent());
        patchStatus(parcelId, courierBody(COURIER_B, "OUT_FOR_DELIVERY")).andExpect(status().isNoContent());
        assertThat(parcels.findById(parcelId).orElseThrow().getStatus()).isEqualTo(ParcelStatus.OUT_FOR_DELIVERY);

        // Dispatch published parcel.assigned itself: Parcel adds only the parcel.status.* events
        assertThat(publishedTypes()).containsExactly("parcel.status.out_for_delivery", "parcel.status.picked_up");
    }

    @Test
    @DisplayName("Dispatch cannot assign a parcel that is already on its way or was cancelled: 409 INVALID_STATE")
    void dispatchCannotAssignAParcelThatMovedOn() throws Exception {
        UUID onItsWay = savedParcel(ParcelStatus.PICKED_UP, COURIER_A);
        UUID cancelled = savedParcel(ParcelStatus.CANCELLED, null);

        patchStatus(onItsWay, dispatchBody(COURIER_B)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_STATE"));
        // a retry of the assignment the courier has already acted on is not an error
        patchStatus(onItsWay, dispatchBody(COURIER_A)).andExpect(status().isNoContent());
        assertThat(history.findByParcelIdOrderBySequenceNumberAsc(onItsWay)).hasSize(1);
        assertThat(parcels.findById(onItsWay).orElseThrow().getStatus()).isEqualTo(ParcelStatus.PICKED_UP);
        patchStatus(cancelled, dispatchBody(COURIER_B)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_STATE"));
        assertThat(parcels.findById(onItsWay).orElseThrow().getCourierId()).isEqualTo(COURIER_A);
    }

    @Test
    @DisplayName("An unknown parcel is 404 and an invalid body is 400 on the status endpoint")
    void statusEndpointErrors() throws Exception {
        patchStatus(UUID.randomUUID(), dispatchBody(COURIER_A))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("PARCEL_NOT_FOUND"));
        patchStatus(savedParcel(ParcelStatus.CREATED, null), "{\"status\":\"ASSIGNED\",\"source\":\"DISPATCH\"}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    // ---- the internal token ----

    @Test
    @DisplayName("Every internal endpoint answers 401 without the right X-Internal-Token")
    void internalEndpointsNeedTheInternalToken() throws Exception {
        UUID parcelId = savedParcel(ParcelStatus.CREATED, null);
        List<Supplier<MockHttpServletRequestBuilder>> calls = List.of(
                () -> patch("/internal/parcels/{id}/status", parcelId).contentType(MediaType.APPLICATION_JSON)
                        .content(dispatchBody(COURIER_A)),
                () -> post("/internal/parcels").contentType(MediaType.APPLICATION_JSON).content(MerchantPayload.JSON),
                () -> get("/internal/parcels"),
                () -> get("/internal/parcels/{id}", parcelId));
        for (Supplier<MockHttpServletRequestBuilder> call : calls) {
            mockMvc.perform(call.get()).andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
            mockMvc.perform(call.get().header("X-Internal-Token", "wrong-token"))
                    .andExpect(status().isUnauthorized());
            mockMvc.perform(call.get().header("Authorization", "Bearer a.b.c"))
                    .andExpect(status().isUnauthorized());
        }
        assertThat(parcels.findById(parcelId).orElseThrow().getStatus()).isEqualTo(ParcelStatus.CREATED);
        assertThat(parcels.count()).isEqualTo(1);
    }

    // ---- the read endpoints Dispatch, Courier and Document use ----

    @Test
    @DisplayName("GET /internal/parcels lists the parcels of a status with exactly the documented fields")
    void unassignedParcelsHaveAStableShape() throws Exception {
        UUID created = savedParcel(ParcelStatus.CREATED, null);
        savedParcel(ParcelStatus.ASSIGNED, COURIER_A);

        JsonNode list = json(mockMvc.perform(internal(get("/internal/parcels")))
                .andExpect(status().isOk()));

        assertThat(list.isArray()).isTrue();
        assertThat(list).hasSize(1);
        JsonNode item = list.get(0);
        assertThat(fields(item)).containsExactlyInAnyOrder(
                "parcelId", "trackingNumber", "pickupZone", "pickupArea", "size", "weight", "createdAt");
        assertThat(item.path("parcelId").asText()).isEqualTo(created.toString());
        assertThat(item.path("trackingNumber").asText()).startsWith("SD26");
        assertThat(item.path("pickupZone").asText()).isEqualTo(PICKUP_ZONE.toString());
        assertThat(item.path("pickupArea").asText()).isEqualTo("Colombo");
        assertThat(item.path("size").asText()).isEqualTo("SMALL");
        assertThat(item.path("weight").isNumber()).isTrue();
        assertThat(item.path("weight").decimalValue()).isEqualByComparingTo("1.5");
        assertThat(Instant.parse(item.path("createdAt").asText())).isEqualTo(Instant.parse("2026-11-17T12:00:00Z"));

        mockMvc.perform(internal(get("/internal/parcels")).param("status", "ASSIGNED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    @DisplayName("GET /internal/parcels/{id} has exactly the documented fields")
    void parcelDetailsHaveAStableShape() throws Exception {
        UUID parcelId = savedParcel(ParcelStatus.ASSIGNED, COURIER_A);

        JsonNode detail = json(mockMvc.perform(internal(get("/internal/parcels/{id}", parcelId)))
                .andExpect(status().isOk()));

        assertThat(fields(detail)).containsExactlyInAnyOrder("parcelId", "trackingNo", "customerId", "pricing",
                "currency", "status", "courierId", "merchantId", "pickupZoneId", "dropoffZoneId");
        assertThat(fields(detail.path("pricing"))).containsExactlyInAnyOrder("baseAmount", "weightAmount",
                "sizeAmount", "expressAmount", "discountAmount", "totalAmount");
        assertThat(detail.path("parcelId").asText()).isEqualTo(parcelId.toString());
        assertThat(detail.path("customerId").asText()).isEqualTo("cust-1");
        assertThat(detail.path("currency").asText()).isEqualTo("LKR");
        assertThat(detail.path("pricing").path("totalAmount").decimalValue()).isEqualByComparingTo("450.00");
        assertThat(detail.path("status").asText()).isEqualTo("ASSIGNED");
        assertThat(detail.path("courierId").asText()).isEqualTo(COURIER_A);
        assertThat(detail.path("merchantId").isNull()).isTrue();
        assertThat(detail.path("pickupZoneId").asText()).isEqualTo(PICKUP_ZONE.toString());
        assertThat(detail.path("dropoffZoneId").asText()).isEqualTo(DROPOFF_ZONE.toString());

        mockMvc.perform(internal(get("/internal/parcels/{id}", UUID.randomUUID())))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("PARCEL_NOT_FOUND"));
    }
}
