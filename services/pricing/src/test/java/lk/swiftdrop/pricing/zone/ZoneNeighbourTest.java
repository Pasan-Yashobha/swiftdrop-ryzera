package lk.swiftdrop.pricing.zone;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * The zone neighbours the Dispatch service asks for ({@code GET /internal/zones/{id}/neighbours}, a JSON array of
 * zone ids) and the administrator endpoints that maintain them.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Testcontainers
class ZoneNeighbourTest {
    static final Instant NOW = Instant.parse("2026-11-11T20:00:00Z");
    static final String TOKEN = "dev-internal-token";

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcClient jdbc;
    @Autowired ZoneRepository zones;

    Zone colombo;
    Zone gampaha;
    Zone kalutara;

    @BeforeEach
    void threeZones() {
        jdbc.sql("DELETE FROM zone_neighbour").update();
        jdbc.sql("DELETE FROM zone").update();
        colombo = zones.saveAndFlush(new Zone("COLOMBO", "Colombo", null, NOW));
        gampaha = zones.saveAndFlush(new Zone("GAMPAHA", "Gampaha", null, NOW));
        kalutara = zones.saveAndFlush(new Zone("KALUTARA", "Kalutara", null, NOW));
    }

    private static RequestPostProcessor admin() {
        return jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
    }

    private ResultActions internalNeighbours(UUID zoneId) throws Exception {
        return mvc.perform(get("/internal/zones/{id}/neighbours", zoneId).header("X-Internal-Token", TOKEN));
    }

    private ResultActions setNeighbours(UUID zoneId, String idsJson) throws Exception {
        return mvc.perform(put("/api/v1/admin/zones/{id}/neighbours", zoneId).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"neighbourIds\":" + idsJson + "}"));
    }

    private static String ids(Zone... zones) {
        StringBuilder json = new StringBuilder("[");
        for (int i = 0; i < zones.length; i++) {
            json.append(i == 0 ? "" : ",").append('"').append(zones[i].getId()).append('"');
        }
        return json.append(']').toString();
    }

    @Test
    void aZoneAndItsNeighboursListEachOtherAndDispatchGetsAJsonArrayOfIds() throws Exception {
        setNeighbours(colombo.getId(), ids(kalutara, gampaha))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.zoneId").value(colombo.getId().toString()))
                .andExpect(jsonPath("$.neighbourIds[0]").value(gampaha.getId().toString()))
                .andExpect(jsonPath("$.neighbourIds[1]").value(kalutara.getId().toString()));

        internalNeighbours(colombo.getId())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0]").value(gampaha.getId().toString()))
                .andExpect(jsonPath("$[1]").value(kalutara.getId().toString()));
        internalNeighbours(gampaha.getId())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0]").value(colombo.getId().toString()));
        mvc.perform(get("/api/v1/admin/zones/{id}/neighbours", kalutara.getId()).with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.neighbourIds[0]").value(colombo.getId().toString()));
    }

    @Test
    void aZoneWithoutNeighboursAnswersAnEmptyArray() throws Exception {
        internalNeighbours(kalutara.getId())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void replacingTheNeighboursRemovesTheOldOnesOnBothSides() throws Exception {
        setNeighbours(colombo.getId(), ids(gampaha)).andExpect(status().isOk());

        setNeighbours(colombo.getId(), ids(kalutara)).andExpect(status().isOk());

        internalNeighbours(gampaha.getId()).andExpect(jsonPath("$.length()").value(0));
        internalNeighbours(kalutara.getId()).andExpect(jsonPath("$[0]").value(colombo.getId().toString()));
        internalNeighbours(colombo.getId()).andExpect(jsonPath("$.length()").value(1));

        setNeighbours(colombo.getId(), "[]").andExpect(status().isOk()).andExpect(jsonPath("$.neighbourIds.length()").value(0));
        internalNeighbours(kalutara.getId()).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void aDuplicateInTheListCountsOnce() throws Exception {
        setNeighbours(colombo.getId(), ids(gampaha, gampaha))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.neighbourIds.length()").value(1));
    }

    @Test
    void deactivatedZonesAreNotListedAndHaveNoAnswer() throws Exception {
        setNeighbours(colombo.getId(), ids(gampaha, kalutara)).andExpect(status().isOk());
        gampaha.deactivate(NOW);
        zones.saveAndFlush(gampaha);

        internalNeighbours(colombo.getId())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0]").value(kalutara.getId().toString()));
        internalNeighbours(gampaha.getId()).andExpect(status().isNotFound());
    }

    @Test
    void anUnknownZoneIsNotFound() throws Exception {
        internalNeighbours(UUID.randomUUID()).andExpect(status().isNotFound());
        setNeighbours(UUID.randomUUID(), "[]").andExpect(status().isNotFound());
    }

    @Test
    void invalidNeighboursAreRefusedAndChangeNothing() throws Exception {
        setNeighbours(colombo.getId(), ids(gampaha)).andExpect(status().isOk());
        Zone closed = zones.saveAndFlush(new Zone("GALLE", "Galle", null, NOW));
        closed.deactivate(NOW);
        zones.saveAndFlush(closed);

        setNeighbours(colombo.getId(), ids(colombo))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("A zone cannot be its own neighbour"));
        setNeighbours(colombo.getId(), "[\"" + UUID.randomUUID() + "\"]")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Unknown or inactive neighbour zone"));
        setNeighbours(colombo.getId(), ids(closed)).andExpect(status().isBadRequest());
        setNeighbours(colombo.getId(), "[null]").andExpect(status().isBadRequest());
        setNeighbours(colombo.getId(), "null").andExpect(status().isBadRequest());
        setNeighbours(colombo.getId(), "[\"not-a-uuid\"]").andExpect(status().isBadRequest());

        assertThat(jdbc.sql("SELECT COUNT(*) FROM zone_neighbour").query(Integer.class).single()).isEqualTo(2);
        internalNeighbours(colombo.getId()).andExpect(jsonPath("$[0]").value(gampaha.getId().toString()));
    }

    @Test
    void theInternalEndpointNeedsTheInternalToken() throws Exception {
        setNeighbours(colombo.getId(), ids(gampaha)).andExpect(status().isOk());

        mvc.perform(get("/internal/zones/{id}/neighbours", colombo.getId())).andExpect(status().isUnauthorized());
        mvc.perform(get("/internal/zones/{id}/neighbours", colombo.getId()).header("X-Internal-Token", "wrong"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/internal/zones/{id}/neighbours", colombo.getId())
                        .header("Authorization", "Bearer some.user.token"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void onlyAnAdministratorMaintainsNeighbours() throws Exception {
        mvc.perform(put("/api/v1/admin/zones/{id}/neighbours", colombo.getId())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"neighbourIds\":[]}"))
                .andExpect(status().isUnauthorized());
        for (String role : new String[] {"CUSTOMER", "MERCHANT", "DISPATCHER"}) {
            RequestPostProcessor user = jwt().authorities(new SimpleGrantedAuthority("ROLE_" + role));
            mvc.perform(put("/api/v1/admin/zones/{id}/neighbours", colombo.getId()).with(user)
                            .contentType(MediaType.APPLICATION_JSON).content("{\"neighbourIds\":[]}"))
                    .andExpect(status().isForbidden());
            mvc.perform(get("/api/v1/admin/zones/{id}/neighbours", colombo.getId()).with(user))
                    .andExpect(status().isForbidden());
        }
    }
}
