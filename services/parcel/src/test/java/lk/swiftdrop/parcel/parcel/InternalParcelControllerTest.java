package lk.swiftdrop.parcel.parcel;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.parcel.common.ApiErrorFactory;
import lk.swiftdrop.parcel.common.GlobalExceptionHandler;
import lk.swiftdrop.parcel.parcel.dto.AddressDto;
import lk.swiftdrop.parcel.parcel.dto.CreateMerchantParcelRequest;
import lk.swiftdrop.parcel.parcel.dto.InternalParcelBookingResponse;
import lk.swiftdrop.parcel.parcel.dto.InternalParcelDetailResponse;
import lk.swiftdrop.parcel.parcel.dto.MoneyDto;
import lk.swiftdrop.parcel.parcel.dto.RecipientDto;
import lk.swiftdrop.parcel.parcel.dto.UnassignedParcelResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class InternalParcelControllerTest {

    @Mock
    private ParcelService parcelService;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        var errorFactory = new ApiErrorFactory(Clock.systemUTC());
        mockMvc = MockMvcBuilders
                .standaloneSetup(new InternalParcelController(parcelService))
                .setControllerAdvice(new GlobalExceptionHandler(errorFactory))
                .build();
    }

    @Test
    @DisplayName("POST /internal/parcels creates parcel and returns 201 Created")
    void testCreateParcel() throws Exception {
        UUID merchantId = UUID.randomUUID();
        UUID quoteId = UUID.randomUUID();

        var request = new CreateMerchantParcelRequest(
                merchantId,
                "ORD-12345",
                new RecipientDto("Recipient", "+94771234567", null),
                new AddressDto("Pickup Line", "Colombo", "00100"),
                new AddressDto("Dropoff Line", "Kandy", "20000"),
                new CreateMerchantParcelRequest.ParcelSpec(new BigDecimal("1.50"), ParcelSize.SMALL, "Books", null),
                "Handle carefully",
                quoteId
        );

        var response = new InternalParcelBookingResponse(
                UUID.randomUUID().toString(), "SD260009999", "CREATED",
                new MoneyDto(new BigDecimal("450.00"), "LKR")
        );

        when(parcelService.createMerchantParcel(any(), eq("key-m-1"))).thenReturn(response);

        mockMvc.perform(post("/internal/parcels")
                        .header("Idempotency-Key", "key-m-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.trackingNo").value("SD260009999"))
                .andExpect(jsonPath("$.fee.amount").value(450.00));
    }

    @Test
    @DisplayName("GET /internal/parcels/{id} returns parcel details")
    void testGetParcelDetails() throws Exception {
        UUID parcelId = UUID.randomUUID();
        UUID pickupZone = UUID.randomUUID();
        UUID dropoffZone = UUID.randomUUID();
        var detail = new InternalParcelDetailResponse(
                parcelId, "SD260001234", "cust-user-1",
                new InternalParcelDetailResponse.PriceBreakdownDto(
                        new BigDecimal("250.00"), new BigDecimal("50.00"), BigDecimal.ZERO,
                        BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("300.00")),
                "LKR", ParcelStatus.ASSIGNED, "CR-7", null, pickupZone, dropoffZone
        );

        when(parcelService.getInternalParcelDetails(parcelId)).thenReturn(detail);

        mockMvc.perform(get("/internal/parcels/{parcelId}", parcelId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.parcelId").value(parcelId.toString()))
                .andExpect(jsonPath("$.trackingNo").value("SD260001234"))
                .andExpect(jsonPath("$.customerId").value("cust-user-1"))
                .andExpect(jsonPath("$.currency").value("LKR"))
                .andExpect(jsonPath("$.pricing.baseAmount").value(250.00))
                .andExpect(jsonPath("$.pricing.totalAmount").value(300.00))
                .andExpect(jsonPath("$.status").value("ASSIGNED"))
                .andExpect(jsonPath("$.courierId").value("CR-7"))
                .andExpect(jsonPath("$.merchantId").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.pickupZoneId").value(pickupZone.toString()))
                .andExpect(jsonPath("$.dropoffZoneId").value(dropoffZone.toString()));
    }

    @Test
    @DisplayName("GET /internal/parcels items have exactly the documented fields, with the pickup zone id of the parcel")
    void testUnassignedParcelShapeIsStable() throws Exception {
        UUID parcelId = UUID.randomUUID();
        UUID zone = UUID.randomUUID();
        var parcel = new UnassignedParcelResponse(
                parcelId, "SD260005556", zone, "Colombo", "SMALL", 1.5, Instant.parse("2026-11-17T12:00:00Z"));
        when(parcelService.getUnassignedParcels(ParcelStatus.CREATED)).thenReturn(List.of(parcel));

        mockMvc.perform(get("/internal/parcels"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].keys()", org.hamcrest.Matchers.containsInAnyOrder(
                        "parcelId", "trackingNumber", "pickupZone", "pickupArea", "size", "weight", "createdAt")))
                .andExpect(jsonPath("$[0].pickupZone").value(zone.toString()));
    }

    @Test
    @DisplayName("POST /internal/parcels takes the exact payload the Merchant service sends: no quoteId")
    void testCreateParcelWithTheMerchantServicePayload() throws Exception {
        UUID orderId = UUID.randomUUID();
        UUID merchantId = UUID.fromString("5f1a7a0e-23c4-4c52-8a61-6a2f8d9c4e01");
        var booked = new InternalParcelBookingResponse(UUID.randomUUID().toString(), "SD260010MER", "CREATED",
                new MoneyDto(new BigDecimal("450.00"), "LKR"));
        when(parcelService.createMerchantParcel(any(), eq(orderId.toString()))).thenReturn(booked);

        mockMvc.perform(post("/internal/parcels")
                        .header("Idempotency-Key", orderId.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MerchantPayload.JSON))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.parcelId").value(booked.parcelId()))
                .andExpect(jsonPath("$.trackingNo").value("SD260010MER"))
                .andExpect(jsonPath("$.status").value("CREATED"))
                .andExpect(jsonPath("$.fee.amount").value(450.00))
                .andExpect(jsonPath("$.fee.currency").value("LKR"));

        ArgumentCaptor<CreateMerchantParcelRequest> sent = ArgumentCaptor.forClass(CreateMerchantParcelRequest.class);
        verify(parcelService).createMerchantParcel(sent.capture(), eq(orderId.toString()));
        CreateMerchantParcelRequest request = sent.getValue();
        assertThat(request.quoteId()).isNull();
        assertThat(request.merchantId()).isEqualTo(merchantId);
        assertThat(request.externalRef()).isEqualTo("ORDER-1001");
        assertThat(request.recipient().name()).isEqualTo("Nimali Perera");
        assertThat(request.recipient().phone()).isEqualTo("+94771234567");
        assertThat(request.pickup().city()).isEqualTo("Colombo");
        assertThat(request.dropoff().city()).isEqualTo("Kandy");
        assertThat(request.parcel().weightKg()).isEqualByComparingTo("2.50");
        assertThat(request.parcel().size()).isEqualTo(ParcelSize.SMALL);
        assertThat(request.notes()).isEqualTo("Call on arrival");
    }

    @Test
    @DisplayName("GET /internal/parcels defaults to CREATED status and returns list")
    void testGetUnassignedParcelsDefaultStatus() throws Exception {
        UUID parcelId = UUID.randomUUID();
        Instant now = Instant.parse("2026-11-17T12:00:00Z");
        var parcel = new UnassignedParcelResponse(
                parcelId, "SD260005555", null, "Colombo", "SMALL", 1.5, now
        );

        when(parcelService.getUnassignedParcels(ParcelStatus.CREATED)).thenReturn(List.of(parcel));

        mockMvc.perform(get("/internal/parcels"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].parcelId").value(parcelId.toString()))
                .andExpect(jsonPath("$[0].trackingNumber").value("SD260005555"))
                .andExpect(jsonPath("$[0].pickupArea").value("Colombo"))
                .andExpect(jsonPath("$[0].size").value("SMALL"))
                .andExpect(jsonPath("$[0].weight").value(1.5));
    }

    @Test
    @DisplayName("GET /internal/parcels?status=RESCHEDULED passes status filter")
    void testGetUnassignedParcelsWithStatusFilter() throws Exception {
        UUID parcelId = UUID.randomUUID();
        Instant now = Instant.parse("2026-11-17T12:00:00Z");
        var parcel = new UnassignedParcelResponse(
                parcelId, "SD260007777", null, "Kandy", "MEDIUM", 2.8, now
        );

        when(parcelService.getUnassignedParcels(ParcelStatus.RESCHEDULED)).thenReturn(List.of(parcel));

        mockMvc.perform(get("/internal/parcels").param("status", "RESCHEDULED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].trackingNumber").value("SD260007777"))
                .andExpect(jsonPath("$[0].pickupArea").value("Kandy"))
                .andExpect(jsonPath("$[0].size").value("MEDIUM"))
                .andExpect(jsonPath("$[0].weight").value(2.8));
    }

    @Test
    @DisplayName("GET /internal/parcels returns empty list when no parcels match")
    void testGetUnassignedParcelsEmpty() throws Exception {
        when(parcelService.getUnassignedParcels(ParcelStatus.CREATED)).thenReturn(Collections.emptyList());

        mockMvc.perform(get("/internal/parcels"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray())
                .andExpect(jsonPath("$.length()").value(0));
    }
}
