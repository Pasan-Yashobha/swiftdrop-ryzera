package com.swiftdrop.reporting.common;

import com.swiftdrop.reporting.config.SecurityConfig;
import com.swiftdrop.reporting.controller.AdminReportController;
import com.swiftdrop.reporting.service.ReportQueryService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.context.request.ServletWebRequest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * M-27: a catch-all handler used to turn every framework 4xx into HTTP 500 and logged nothing. The framework's own
 * exceptions keep their status, and only an unexpected failure is a (logged) 500.
 */
@WebMvcTest(AdminReportController.class)
@Import({SecurityConfig.class, ApiErrorWriter.class, GlobalExceptionHandler.class})
@ExtendWith(OutputCaptureExtension.class)
class GlobalExceptionHandlerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private GlobalExceptionHandler handler;

    @MockBean
    private ReportQueryService reportQueryService;

    @MockBean
    private org.springframework.security.oauth2.jwt.JwtDecoder jwtDecoder;

    @Test
    @DisplayName("wrong HTTP method: 405 with the Allow header, not 500")
    @WithMockUser(roles = "ADMIN")
    void wrongMethodIs405() throws Exception {
        mockMvc.perform(post("/api/v1/admin/reports/summary"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(header().string("Allow", org.hamcrest.Matchers.containsString("GET")))
                .andExpect(jsonPath("$.status").value(405))
                .andExpect(jsonPath("$.errorCode").value("METHOD_NOT_ALLOWED"))
                .andExpect(jsonPath("$.path").value("/api/v1/admin/reports/summary"));
    }

    @Test
    @DisplayName("unparsable query parameter (uuid, date): 400 naming the parameter, not 500")
    @WithMockUser(roles = "ADMIN")
    void badParameterIs400() throws Exception {
        mockMvc.perform(get("/api/v1/admin/reports/deliveries-per-day").param("zoneId", "not-a-uuid"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").value("Parameter 'zoneId' has an invalid value"));

        mockMvc.perform(get("/api/v1/admin/reports/summary").param("from", "yesterday"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").value("Parameter 'from' has an invalid value"));
    }

    @Test
    @DisplayName("unknown path: 404 in the shared error format, not 500")
    @WithMockUser(roles = "ADMIN")
    void unknownPathIs404() throws Exception {
        mockMvc.perform(get("/api/v1/admin/reports/does-not-exist"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.errorCode").value("RESOURCE_NOT_FOUND"))
                .andExpect(jsonPath("$.status").value(404));
    }

    @Test
    @DisplayName("a domain error still carries its own status and code")
    @WithMockUser(roles = "ADMIN")
    void domainErrorKeepsItsCode() throws Exception {
        when(reportQueryService.getSummary(any(), any()))
                .thenThrow(new BadRequestException(ErrorCode.INVALID_DATE_RANGE, "from must not be after to"));

        mockMvc.perform(get("/api/v1/admin/reports/summary"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("INVALID_DATE_RANGE"))
                .andExpect(jsonPath("$.message").value("from must not be after to"));
    }

    @Test
    @DisplayName("an unexpected failure is a 500 without internals in the body, and it is logged with its stack trace")
    @WithMockUser(roles = "ADMIN")
    void unexpectedFailureIsLoggedAndHidden(CapturedOutput output) throws Exception {
        when(reportQueryService.getSummary(any(), any()))
                .thenThrow(new IllegalStateException("jdbc:postgresql://secret-host/reporting_db is down"));

        String body = mockMvc.perform(get("/api/v1/admin/reports/summary"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.errorCode").value("INTERNAL_ERROR"))
                .andExpect(jsonPath("$.message").value("An unexpected error occurred"))
                .andReturn().getResponse().getContentAsString();

        assertThat(body).doesNotContain("secret-host");
        assertThat(output).contains("Unhandled exception on GET /api/v1/admin/reports/summary")
                .contains("java.lang.IllegalStateException")
                .contains("secret-host");
    }

    @Test
    @DisplayName("access denied by @PreAuthorize inside the controller is 403, not 500")
    void accessDeniedIs403() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/admin/reports/zones");

        ResponseEntity<ApiError> response = handler.handleAccessDenied(new AccessDeniedException("denied"), request);

        assertThat(response.getStatusCode().value()).isEqualTo(403);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().errorCode()).isEqualTo("FORBIDDEN");
        assertThat(response.getBody().path()).isEqualTo("/api/v1/admin/reports/zones");
    }

    @Test
    @DisplayName("an authentication failure inside the controller is 401, not 500")
    void authenticationFailureIs401() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/admin/reports/zones");

        ResponseEntity<ApiError> response = handler.handleAuthentication(new BadCredentialsException("bad"), request);

        assertThat(response.getStatusCode().value()).isEqualTo(401);
        assertThat(response.getBody().errorCode()).isEqualTo("UNAUTHORIZED");
    }

    @Test
    @DisplayName("other framework exceptions keep the status Spring chose (415, missing parameter)")
    void otherFrameworkExceptionsKeepTheirStatus() throws Exception {
        ServletWebRequest request = new ServletWebRequest(new MockHttpServletRequest("PUT", "/api/v1/admin/reports/zones"));

        ResponseEntity<Object> unsupported = handler.handleException(
                new HttpMediaTypeNotSupportedException(MediaType.TEXT_PLAIN, java.util.List.of(MediaType.APPLICATION_JSON),
                        HttpMethod.PUT), request);
        assertThat(unsupported.getStatusCode().value()).isEqualTo(415);
        assertThat(((ApiError) unsupported.getBody()).errorCode()).isEqualTo("UNSUPPORTED_MEDIA_TYPE");
        assertThat(unsupported.getHeaders().getContentType()).isEqualTo(MediaType.APPLICATION_JSON);

        ResponseEntity<Object> missing = handler.handleException(
                new MissingServletRequestParameterException("zoneId", "UUID"), request);
        assertThat(missing.getStatusCode().value()).isEqualTo(400);
        assertThat(((ApiError) missing.getBody()).message()).isEqualTo("Required parameter 'zoneId' is missing");

        ResponseEntity<Object> method = handler.handleException(
                new HttpRequestMethodNotSupportedException("PUT", java.util.List.of("GET")), request);
        assertThat(method.getStatusCode().value()).isEqualTo(405);
        assertThat(method.getHeaders().getAllow()).containsExactly(HttpMethod.GET);
    }
}
