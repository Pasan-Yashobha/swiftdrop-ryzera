package lk.swiftdrop.dispatch.client;

import java.net.ServerSocket;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer.Response;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.web.client.RestTemplateBuilder;

import static org.assertj.core.api.Assertions.assertThat;

class PricingZoneClientTest {

    private final UUID zone = UUID.randomUUID();
    private final UUID neighbour = UUID.randomUUID();

    private StubHttpServer pricing;
    private PricingZoneClient client;

    @BeforeEach
    void setUp() {
        pricing = StubHttpServer.start();
        client = clientFor(pricing.baseUrl());
    }

    @AfterEach
    void tearDown() {
        pricing.close();
    }

    private static PricingZoneClient clientFor(String url) {
        return new PricingZoneClient(new RestTemplateBuilder(),
                TestProperties.integration("http://parcel.invalid", url, TestProperties.INTERNAL_TOKEN));
    }

    @Test
    @DisplayName("Neighbours are read with the internal token and cached")
    void readsAndCachesNeighbours() {
        pricing.respondWith(request -> Response.json(200, "[\"" + neighbour + "\"]"));

        assertThat(client.getNeighbours(zone)).contains(Set.of(neighbour));
        assertThat(client.getNeighbours(zone)).contains(Set.of(neighbour));

        assertThat(pricing.requests()).hasSize(1);
        StubHttpServer.Request request = pricing.requests().get(0);
        assertThat(request.path()).isEqualTo("/internal/zones/" + zone + "/neighbours");
        assertThat(request.header("X-Internal-Token")).isEqualTo(TestProperties.INTERNAL_TOKEN);
    }

    @Test
    @DisplayName("A zone without neighbours is an empty set, which is different from not knowing")
    void emptyAnswerIsKnown() {
        pricing.respondWith(request -> Response.json(200, "[]"));

        assertThat(client.getNeighbours(zone)).contains(Set.of());
    }

    @Test
    @DisplayName("Pricing does not provide the endpoint (404): unknown, and not asked again for every parcel")
    void missingEndpointIsUnknownAndRemembered() {
        pricing.respondWith(request -> Response.json(404, "{}"));

        assertThat(client.getNeighbours(zone)).isEmpty();
        assertThat(client.getNeighbours(zone)).isEmpty();

        assertThat(pricing.requests()).hasSize(1);
    }

    @Test
    @DisplayName("Pricing unreachable: unknown instead of an error")
    void unreachablePricingIsUnknown() throws Exception {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            closedPort = socket.getLocalPort();
        }

        assertThat(clientFor("http://127.0.0.1:" + closedPort).getNeighbours(zone)).isEqualTo(Optional.empty());
    }

    @Test
    @DisplayName("No zone, no lookup")
    void nullZoneIsUnknown() {
        assertThat(client.getNeighbours(null)).isEmpty();
        assertThat(pricing.requests()).isEmpty();
    }
}
