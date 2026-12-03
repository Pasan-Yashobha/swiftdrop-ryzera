package lk.swiftdrop.dispatch.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.ServerSocket;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.dispatch.common.BadGatewayException;
import lk.swiftdrop.dispatch.common.ConflictException;
import lk.swiftdrop.dispatch.common.ErrorCode;
import lk.swiftdrop.dispatch.common.NotFoundException;
import lk.swiftdrop.dispatch.common.ServiceUnavailableException;
import lk.swiftdrop.dispatch.dto.UnassignedParcel;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer.Response;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.web.client.RestTemplateBuilder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Talks to a real (local) HTTP server, so the request factory of the production RestTemplate is exercised too. */
class ParcelClientTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private final UUID parcelId = UUID.randomUUID();
    private final UUID courierId = UUID.randomUUID();

    private StubHttpServer parcel;
    private ParcelClient client;

    @BeforeEach
    void setUp() {
        parcel = StubHttpServer.start();
        client = clientFor(parcel.baseUrl(), TestProperties.INTERNAL_TOKEN);
    }

    @AfterEach
    void tearDown() {
        parcel.close();
    }

    private static ParcelClient clientFor(String url, String token) {
        return new ParcelClient(new RestTemplateBuilder(), TestProperties.integration(url, "http://pricing.invalid", token));
    }

    @Test
    @DisplayName("Waiting parcels (CREATED and RESCHEDULED) come from Parcel with the internal token, oldest first")
    void listsWaitingParcelsWithTheInternalToken() {
        UUID older = UUID.randomUUID();
        UUID newer = UUID.randomUUID();
        UUID rescheduled = UUID.randomUUID();
        parcel.respondWith(request -> switch (request.query()) {
            case "status=CREATED" -> Response.json(200, "[" + parcelJson(newer, "SD-2", "2026-11-02T10:00:00Z") + ","
                    + parcelJson(older, "SD-1", "2026-11-01T10:00:00Z") + "]");
            case "status=RESCHEDULED" -> Response.json(200, "[" + parcelJson(rescheduled, "SD-3", "2026-11-01T12:00:00Z") + "]");
            default -> Response.json(400, "{}");
        });

        List<UnassignedParcel> parcels = client.getAwaitingParcels();

        assertThat(parcels).extracting(UnassignedParcel::parcelId).containsExactly(older, rescheduled, newer);
        UnassignedParcel first = parcels.get(0);
        assertThat(first.trackingNumber()).isEqualTo("SD-1");
        assertThat(first.pickupArea()).isEqualTo("Colombo");
        assertThat(first.size()).isEqualTo("SMALL");
        assertThat(first.weight()).isEqualTo(1.5);
        assertThat(first.createdAt()).isEqualTo(Instant.parse("2026-11-01T10:00:00Z"));
        assertThat(parcel.requests()).hasSize(2).allSatisfy(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo("/internal/parcels");
            assertThat(request.header("X-Internal-Token")).isEqualTo(TestProperties.INTERNAL_TOKEN);
            assertThat(request.header("X-Correlation-Id")).isNotBlank();
        });
    }

    @Test
    @DisplayName("The queue is filtered by zone or area and size and paged, oldest first")
    void filtersAndPagesTheQueue() {
        UUID p1 = UUID.randomUUID();
        UUID p2 = UUID.randomUUID();
        UUID p3 = UUID.randomUUID();
        parcel.respondWith(request -> request.query().equals("status=CREATED")
                ? Response.json(200, "[" + parcelJson(p3, "SD-3", "2026-11-03T10:00:00Z") + ","
                + parcelJson(p1, "SD-1", "2026-11-01T10:00:00Z") + ","
                + parcelJson(p2, "SD-2", "2026-11-02T10:00:00Z").replace("\"Colombo\"", "\"Kandy\"") + "]")
                : Response.json(200, "[]"));

        assertThat(client.getUnassignedParcels("colombo", null, 0, 10)).extracting(UnassignedParcel::parcelId)
                .containsExactly(p1, p3);
        assertThat(client.getUnassignedParcels(null, "small", 0, 2)).extracting(UnassignedParcel::parcelId)
                .containsExactly(p1, p2);
        assertThat(client.getUnassignedParcels(null, null, 1, 2)).extracting(UnassignedParcel::parcelId)
                .containsExactly(p3);
        assertThat(client.getUnassignedParcels(null, "LARGE", 0, 10)).isEmpty();
    }

    @Test
    @DisplayName("An assignment is written back with PATCH status=ASSIGNED, source=DISPATCH and the internal token")
    void writesTheAssignmentBackToParcel() throws Exception {
        parcel.respondWith(request -> Response.noContent());

        client.assignCourier(parcelId, courierId);

        assertThat(parcel.requests()).hasSize(1);
        StubHttpServer.Request request = parcel.requests().get(0);
        assertThat(request.method()).isEqualTo("PATCH");
        assertThat(request.path()).isEqualTo("/internal/parcels/" + parcelId + "/status");
        assertThat(request.header("X-Internal-Token")).isEqualTo(TestProperties.INTERNAL_TOKEN);
        assertThat(request.header("Content-Type")).startsWith("application/json");
        JsonNode body = JSON.readTree(request.body());
        assertThat(body.size()).isEqualTo(3);
        assertThat(body.get("courierId").asText()).isEqualTo(courierId.toString());
        assertThat(body.get("status").asText()).isEqualTo("ASSIGNED");
        assertThat(body.get("source").asText()).isEqualTo("DISPATCH");
    }

    @Test
    @DisplayName("Parcel unreachable: a 503 error, never made-up parcels")
    void unreachableParcelIsAnError() throws Exception {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            closedPort = socket.getLocalPort();
        }
        ParcelClient offline = clientFor("http://127.0.0.1:" + closedPort, TestProperties.INTERNAL_TOKEN);

        assertThatThrownBy(() -> offline.getUnassignedParcels(null, null, 0, 50))
                .isInstanceOfSatisfying(ServiceUnavailableException.class, ex -> {
                    assertThat(ex.status().value()).isEqualTo(503);
                    assertThat(ex.code()).isEqualTo(ErrorCode.SERVICE_UNAVAILABLE);
                    assertThat(ex.getMessage()).contains("Parcel service");
                });
        assertThatThrownBy(() -> offline.assignCourier(parcelId, courierId)).isInstanceOf(ServiceUnavailableException.class);
    }

    @Test
    @DisplayName("A failing Parcel service (5xx) is a 503 error")
    void serverErrorIsServiceUnavailable() {
        parcel.respondWith(request -> Response.json(500, "{\"code\":\"INTERNAL_ERROR\"}"));

        assertThatThrownBy(() -> client.getAwaitingParcels()).isInstanceOf(ServiceUnavailableException.class)
                .hasMessageContaining("HTTP 500");
        assertThatThrownBy(() -> client.assignCourier(parcelId, courierId)).isInstanceOf(ServiceUnavailableException.class);
    }

    @Test
    @DisplayName("A rejected internal token (401) is a 502 error that points at the configuration")
    void rejectedTokenIsBadGateway() {
        parcel.respondWith(request -> Response.json(401, "{\"code\":\"UNAUTHENTICATED\"}"));

        assertThatThrownBy(() -> client.getAwaitingParcels()).isInstanceOfSatisfying(BadGatewayException.class, ex -> {
            assertThat(ex.status().value()).isEqualTo(502);
            assertThat(ex.getMessage()).contains("HTTP 401").contains("internal token");
        });
        assertThatThrownBy(() -> client.assignCourier(parcelId, courierId)).isInstanceOf(BadGatewayException.class);
    }

    @Test
    @DisplayName("An answer that is not JSON is a 502 error")
    void unreadableAnswerIsBadGateway() {
        parcel.respondWith(request -> Response.json(200, "this is not json"));

        assertThatThrownBy(() -> client.getAwaitingParcels()).isInstanceOf(BadGatewayException.class);
    }

    @Test
    @DisplayName("Assigning an unknown parcel is a 404")
    void unknownParcelIsNotFound() {
        parcel.respondWith(request -> Response.json(404, "{\"code\":\"PARCEL_NOT_FOUND\"}"));

        assertThatThrownBy(() -> client.assignCourier(parcelId, courierId)).isInstanceOf(NotFoundException.class)
                .hasMessageContaining(parcelId.toString());
    }

    @Test
    @DisplayName("Parcel already claimed by another courier is 409 PARCEL_ALREADY_ASSIGNED, any other 409 is INVALID_STATE")
    void conflictsAreTranslated() {
        parcel.respondWith(request -> Response.json(409, "{\"code\":\"COURIER_MISMATCH\",\"message\":\"secret detail\"}"));
        assertThatThrownBy(() -> client.assignCourier(parcelId, courierId)).isInstanceOfSatisfying(ConflictException.class, ex -> {
            assertThat(ex.code()).isEqualTo(ErrorCode.PARCEL_ALREADY_ASSIGNED);
            assertThat(ex.getMessage()).doesNotContain("secret detail");
        });

        parcel.respondWith(request -> Response.json(409, "{\"code\":\"INVALID_STATE\"}"));
        assertThatThrownBy(() -> client.assignCourier(parcelId, courierId)).isInstanceOfSatisfying(ConflictException.class,
                ex -> assertThat(ex.code()).isEqualTo(ErrorCode.INVALID_STATE));

        parcel.respondWith(request -> Response.json(409, "not json"));
        assertThatThrownBy(() -> client.assignCourier(parcelId, courierId)).isInstanceOfSatisfying(ConflictException.class,
                ex -> assertThat(ex.code()).isEqualTo(ErrorCode.INVALID_STATE));
    }

    @Test
    @DisplayName("Without a configured token no header is sent (Parcel will answer 401, which is reported)")
    void noTokenNoHeader() {
        ParcelClient withoutToken = clientFor(parcel.baseUrl(), "");
        parcel.respondWith(request -> Response.json(200, "[]"));

        assertThat(withoutToken.getAwaitingParcels()).isEmpty();
        assertThat(parcel.requests()).allSatisfy(request -> assertThat(request.header("X-Internal-Token")).isNull());
    }

    private static String parcelJson(UUID id, String trackingNumber, String createdAt) {
        // The shape of Parcel's UnassignedParcelResponse; pickupZone is null today
        return "{\"parcelId\":\"" + id + "\",\"trackingNumber\":\"" + trackingNumber + "\",\"pickupZone\":null,"
                + "\"pickupArea\":\"Colombo\",\"size\":\"SMALL\",\"weight\":1.5,\"createdAt\":\"" + createdAt + "\"}";
    }
}
