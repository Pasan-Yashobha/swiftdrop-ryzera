package com.swiftdrop.reporting.controller;

import com.swiftdrop.reporting.client.MerchantLookupClient;
import com.swiftdrop.reporting.common.ApiErrorWriter;
import com.swiftdrop.reporting.common.GlobalExceptionHandler;
import com.swiftdrop.reporting.config.SecurityConfig;
import com.swiftdrop.reporting.dto.MerchantOrdersResponse;
import com.swiftdrop.reporting.service.ReportQueryService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(MerchantReportController.class)
@Import({SecurityConfig.class, ApiErrorWriter.class, GlobalExceptionHandler.class})
class MerchantReportEndpointTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private ReportQueryService reportQueryService;

    @MockBean
    private MerchantLookupClient merchantLookup;

    @MockBean
    private org.springframework.security.oauth2.jwt.JwtDecoder jwtDecoder;

    @Test
    @DisplayName("T6: Non-merchant role (COURIER) is rejected with 403 Forbidden")
    @WithMockUser(roles = "COURIER")
    void testCourierCannotAccessMerchantEndpoint() throws Exception {
        mockMvc.perform(get("/api/v1/merchant/reports/orders"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Merchant role with JWT extracts merchant ID from token claims")
    void testMerchantOrdersExtractsMerchantIdFromJwt() throws Exception {
        UUID merchantId = UUID.randomUUID();
        when(reportQueryService.getMerchantOrders(any(), any(), eq(merchantId)))
                .thenReturn(new MerchantOrdersResponse(merchantId, "Acme Corp", 10, 8, 2, List.of()));

        mockMvc.perform(get("/api/v1/merchant/reports/orders")
                        .with(jwt().authorities(new SimpleGrantedAuthority("ROLE_MERCHANT"))
                                .jwt(token -> token.claim("merchant_id", merchantId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.merchantId").value(merchantId.toString()))
                .andExpect(jsonPath("$.merchantName").value("Acme Corp"))
                .andExpect(jsonPath("$.totalDelivered").value(8));
        verifyNoInteractions(merchantLookup);
    }

    @Test
    @DisplayName("The merchantId claim (camel case) is used as well, without asking the Merchant Service")
    void testCamelCaseClaim() throws Exception {
        UUID merchantId = UUID.randomUUID();
        when(reportQueryService.getMerchantOrders(any(), any(), eq(merchantId)))
                .thenReturn(new MerchantOrdersResponse(merchantId, "Acme Corp", 1, 1, 0, List.of()));

        mockMvc.perform(get("/api/v1/merchant/reports/orders")
                        .with(jwt().authorities(new SimpleGrantedAuthority("ROLE_MERCHANT"))
                                .jwt(token -> token.claim("merchantId", merchantId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.merchantId").value(merchantId.toString()));
        verifyNoInteractions(merchantLookup);
    }

    @Test
    @DisplayName("An invalid merchant id claim is a 400")
    void testInvalidClaim() throws Exception {
        mockMvc.perform(get("/api/v1/merchant/reports/orders")
                        .with(jwt().authorities(new SimpleGrantedAuthority("ROLE_MERCHANT"))
                                .jwt(token -> token.claim("merchant_id", "not-a-uuid"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("VALIDATION_ERROR"));
        verifyNoInteractions(reportQueryService);
    }

    @Test
    @DisplayName("M-16 follow-up: Identity tokens have no merchant claim, the merchant account of the user is looked up, not the user id used")
    void testMerchantOfTheSignedInUserIsLookedUp() throws Exception {
        UUID userId = UUID.randomUUID();
        UUID merchantId = UUID.randomUUID();
        when(merchantLookup.findMerchantId(eq(userId.toString()), eq("the-user-token")))
                .thenReturn(Optional.of(merchantId));
        when(reportQueryService.getMerchantOrders(any(), any(), eq(merchantId)))
                .thenReturn(new MerchantOrdersResponse(merchantId, "Acme Corp", 4, 3, 1, List.of()));

        mockMvc.perform(get("/api/v1/merchant/reports/orders")
                        .with(jwt().authorities(new SimpleGrantedAuthority("ROLE_MERCHANT"))
                                .jwt(token -> token.subject(userId.toString()).tokenValue("the-user-token"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.merchantId").value(merchantId.toString()))
                .andExpect(jsonPath("$.totalCreated").value(4));

        verify(reportQueryService, never()).getMerchantOrders(any(), any(), eq(userId));
    }

    @Test
    @DisplayName("A merchant user without a merchant account gets 403, not the report of another id")
    void testUserWithoutMerchantAccountIsForbidden() throws Exception {
        UUID userId = UUID.randomUUID();
        when(merchantLookup.findMerchantId(eq(userId.toString()), any())).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/v1/merchant/reports/orders")
                        .with(jwt().authorities(new SimpleGrantedAuthority("ROLE_MERCHANT"))
                                .jwt(token -> token.subject(userId.toString()))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.errorCode").value("FORBIDDEN"))
                .andExpect(jsonPath("$.message").value("No merchant account is linked to this user"));
        verifyNoInteractions(reportQueryService);
    }

    @Test
    @DisplayName("When the Merchant Service cannot answer the report is a 503, not a guess")
    void testMerchantServiceDown() throws Exception {
        when(merchantLookup.findMerchantId(any(), any()))
                .thenThrow(new MerchantLookupClient.MerchantLookupUnavailableException("Merchant Service unavailable"));

        mockMvc.perform(get("/api/v1/merchant/reports/orders")
                        .with(jwt().authorities(new SimpleGrantedAuthority("ROLE_MERCHANT"))
                                .jwt(token -> token.subject(UUID.randomUUID().toString()))))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.errorCode").value("SERVICE_UNAVAILABLE"));
        verifyNoInteractions(reportQueryService);
    }
}
