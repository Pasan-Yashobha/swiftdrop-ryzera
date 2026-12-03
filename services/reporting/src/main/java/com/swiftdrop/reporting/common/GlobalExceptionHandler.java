package com.swiftdrop.reporting.common;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.ServletWebRequest;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

/**
 * Converts all exceptions into the team's shared {@link ApiError} JSON format.
 *
 * <p>Exceptions raised by Spring MVC itself (unknown path, wrong method or media type, missing or malformed
 * parameter, ...) keep the status Spring chose; only what nobody anticipated becomes a logged HTTP 500.
 */
@RestControllerAdvice
public class GlobalExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ApiError> handleApiException(ApiException ex, HttpServletRequest req) {
        ApiError body = ApiError.of(
                ex.getStatus().value(),
                ex.getErrorCode(),
                ex.getMessage(),
                MDC.get(CorrelationIdFilter.CORRELATION_ID_MDC_KEY),
                req.getRequestURI());
        return ResponseEntity.status(ex.getStatus()).body(body);
    }

    /** Thrown by {@code @PreAuthorize} inside the controller, where the security filter chain cannot see it. */
    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiError> handleAccessDenied(AccessDeniedException ex, HttpServletRequest req) {
        return respond(403, ErrorCode.FORBIDDEN, "Access denied", req.getRequestURI());
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ApiError> handleAuthentication(AuthenticationException ex, HttpServletRequest req) {
        return respond(401, ErrorCode.UNAUTHORIZED, "Authentication required", req.getRequestURI());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleGeneral(Exception ex, HttpServletRequest req) {
        // Never expose internal details to the caller, but do not lose them either
        log.error("Unhandled exception on {} {}", req.getMethod(), req.getRequestURI(), ex);
        return respond(500, ErrorCode.INTERNAL_ERROR, "An unexpected error occurred", req.getRequestURI());
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException ex,
                                                                  HttpHeaders headers,
                                                                  HttpStatusCode status,
                                                                  WebRequest request) {
        String message = ex.getBindingResult().getFieldErrors().stream()
                .map(fe -> fe.getField() + ": " + fe.getDefaultMessage())
                .reduce("", (a, b) -> a.isEmpty() ? b : a + "; " + b);
        return body(status, ErrorCode.VALIDATION_ERROR, message, headers, request);
    }

    @Override
    protected ResponseEntity<Object> handleMissingServletRequestParameter(MissingServletRequestParameterException ex,
                                                                          HttpHeaders headers,
                                                                          HttpStatusCode status,
                                                                          WebRequest request) {
        return body(status, ErrorCode.VALIDATION_ERROR,
                "Required parameter '" + ex.getParameterName() + "' is missing", headers, request);
    }

    @Override
    protected ResponseEntity<Object> handleTypeMismatch(TypeMismatchException ex,
                                                        HttpHeaders headers,
                                                        HttpStatusCode status,
                                                        WebRequest request) {
        String name = ex instanceof MethodArgumentTypeMismatchException mismatch ? mismatch.getName() : ex.getPropertyName();
        return body(status, ErrorCode.VALIDATION_ERROR,
                "Parameter '" + name + "' has an invalid value", headers, request);
    }

    /** Everything else Spring MVC raises (404, 405, 406, 415, ...): code and message follow the status. */
    @Override
    protected ResponseEntity<Object> handleExceptionInternal(Exception ex, Object body, HttpHeaders headers,
                                                             HttpStatusCode statusCode, WebRequest request) {
        if (statusCode.is5xxServerError()) {
            log.error("Unhandled framework exception on {}", path(request), ex);
        }
        return body(statusCode, codeFor(statusCode), messageFor(statusCode), headers, request);
    }

    private static ErrorCode codeFor(HttpStatusCode status) {
        return switch (status.value()) {
            case 401 -> ErrorCode.UNAUTHORIZED;
            case 403 -> ErrorCode.FORBIDDEN;
            case 404 -> ErrorCode.RESOURCE_NOT_FOUND;
            case 405 -> ErrorCode.METHOD_NOT_ALLOWED;
            case 406, 415 -> ErrorCode.UNSUPPORTED_MEDIA_TYPE;
            default -> status.is5xxServerError() ? ErrorCode.INTERNAL_ERROR : ErrorCode.VALIDATION_ERROR;
        };
    }

    private static String messageFor(HttpStatusCode status) {
        return switch (status.value()) {
            case 404 -> "The requested resource was not found";
            case 405 -> "This HTTP method is not supported for this endpoint";
            case 406, 415 -> "This content type is not supported";
            default -> status.is5xxServerError() ? "An unexpected error occurred" : "The request could not be processed";
        };
    }

    private static ResponseEntity<ApiError> respond(int status, ErrorCode code, String message, String path) {
        ApiError body = ApiError.of(status, code, message, MDC.get(CorrelationIdFilter.CORRELATION_ID_MDC_KEY), path);
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(body);
    }

    /** JSON whatever the client's Accept header says, so that even a 406 carries the error body. */
    private static ResponseEntity<Object> body(HttpStatusCode status, ErrorCode code, String message,
                                               HttpHeaders headers, WebRequest request) {
        ApiError body = ApiError.of(status.value(), code, message,
                MDC.get(CorrelationIdFilter.CORRELATION_ID_MDC_KEY), path(request));
        return ResponseEntity.status(status).headers(headers).contentType(MediaType.APPLICATION_JSON).body(body);
    }

    private static String path(WebRequest request) {
        return request instanceof ServletWebRequest servletRequest ? servletRequest.getRequest().getRequestURI() : "";
    }
}
