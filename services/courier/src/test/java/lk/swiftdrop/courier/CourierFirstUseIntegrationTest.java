package lk.swiftdrop.courier;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import lk.swiftdrop.courier.domain.CourierProfile;
import lk.swiftdrop.courier.domain.OutboxEvent;
import lk.swiftdrop.courier.domain.VehicleType;
import lk.swiftdrop.courier.event.LocationEventPublisher;
import lk.swiftdrop.courier.event.OutboxService;
import lk.swiftdrop.courier.repository.CourierProfileRepository;
import lk.swiftdrop.courier.repository.OutboxEventRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.IllegalTransactionStateException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * M-07 and H-07 against the real application on H2: a courier who never had a profile gets one on first use (profile,
 * availability, GPS) instead of 404, exactly once, and Dispatch is told through the outbox.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CourierFirstUseIntegrationTest {

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper mapper;
    @Autowired
    private CourierProfileRepository profiles;
    @Autowired
    private OutboxEventRepository outbox;
    @Autowired
    private OutboxService outboxService;

    @MockBean
    private LocationEventPublisher locationPublisher;

    private static RequestPostProcessor token(UUID subject, String role, String fullName) {
        return jwt().jwt(token -> {
            token.subject(subject.toString());
            if (fullName != null) {
                token.claim("fullName", fullName);
            }
        }).authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }

    private List<JsonNode> availabilityEvents(UUID courierId) {
        return outbox.findAll().stream()
                .filter(event -> event.getAggregateId().equals(courierId.toString()))
                .filter(event -> event.getEventType().equals("courier.availability.changed"))
                .sorted(Comparator.comparing(OutboxEvent::getCreatedAt))
                .map(event -> {
                    try {
                        return mapper.readTree(event.getPayload());
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                })
                .toList();
    }

    @Test
    void theProfileIsCreatedFromTheTokenOnTheFirstGetAndDispatchIsTold() throws Exception {
        UUID courierId = UUID.randomUUID();

        mockMvc.perform(get("/api/v1/courier/profile").with(token(courierId, "COURIER", "Saman Perera")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.courierId").value(courierId.toString()))
                .andExpect(jsonPath("$.fullName").value("Saman Perera"))
                .andExpect(jsonPath("$.isAvailable").value(true))
                .andExpect(jsonPath("$.activeDeliveries").value(0))
                .andExpect(jsonPath("$.vehicleType").value("BIKE"));

        assertThat(profiles.findByCourierId(courierId)).isPresent();
        assertThat(availabilityEvents(courierId)).singleElement().satisfies(event -> {
            assertThat(event.get("eventType").asText()).isEqualTo("courier.availability.changed");
            assertThat(event.get("producer").asText()).isEqualTo("courier-service");
            assertThat(event.get("aggregateId").asText()).isEqualTo(courierId.toString());
            assertThat(event.at("/data/courierId").asText()).isEqualTo(courierId.toString());
            assertThat(event.at("/data/available").asBoolean()).isTrue();
        });
    }

    @Test
    void askingAgainDoesNotCreateAnotherProfileOrAnotherEvent() throws Exception {
        UUID courierId = UUID.randomUUID();

        for (int i = 0; i < 3; i++) {
            mockMvc.perform(get("/api/v1/courier/profile").with(token(courierId, "COURIER", "Saman Perera")))
                    .andExpect(status().isOk());
        }

        assertThat(profiles.findAll().stream().filter(p -> p.getCourierId().equals(courierId))).hasSize(1);
        assertThat(availabilityEvents(courierId)).hasSize(1);
    }

    @Test
    void theFirstAvailabilityToggleOfANewCourierWorksAndIsPublished() throws Exception {
        UUID courierId = UUID.randomUUID();

        mockMvc.perform(patch("/api/v1/courier/profile/availability")
                        .with(token(courierId, "COURIER", "Nimal Silva"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"available\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.isAvailable").value(false))
                .andExpect(jsonPath("$.fullName").value("Nimal Silva"));
        assertThat(profiles.findByCourierId(courierId)).get().extracting(CourierProfile::isAvailable).isEqualTo(false);

        mockMvc.perform(patch("/api/v1/courier/profile/availability")
                        .with(token(courierId, "COURIER", "Nimal Silva"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"available\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.isAvailable").value(true));

        // creation (available), first toggle (not available), second toggle (available), in that order
        assertThat(availabilityEvents(courierId))
                .extracting(event -> event.at("/data/available").asBoolean())
                .containsExactly(true, false, true);
        assertThat(availabilityEvents(courierId)).allSatisfy(event ->
                assertThat(event.at("/data/courierId").asText()).isEqualTo(courierId.toString()));
    }

    @Test
    void theFirstGpsReportOfANewCourierWorks() throws Exception {
        UUID courierId = UUID.randomUUID();

        mockMvc.perform(post("/api/v1/courier/location")
                        .with(token(courierId, "COURIER", "Kasun Fernando"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lat\":6.9271,\"lng\":79.8612,\"recordedAt\":\"2026-01-01T00:00:00Z\"}"))
                .andExpect(status().isNoContent());

        verify(locationPublisher).publish(org.mockito.ArgumentMatchers.eq(courierId), any(), any());
        assertThat(profiles.findByCourierId(courierId)).get().satisfies(profile -> {
            assertThat(profile.getFullName()).isEqualTo("Kasun Fernando");
            assertThat(profile.getLastLocationReportAt()).isNotNull();
        });
    }

    @Test
    void anAdminOnTheCourierApiIsNotMadeACourier() throws Exception {
        UUID adminId = UUID.randomUUID();

        mockMvc.perform(get("/api/v1/courier/profile").with(token(adminId, "ADMIN", "Admin Person")))
                .andExpect(status().isNotFound());
        mockMvc.perform(patch("/api/v1/courier/profile/availability").with(token(adminId, "ADMIN", "Admin Person"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"available\":true}"))
                .andExpect(status().isNotFound());

        assertThat(profiles.findByCourierId(adminId)).isEmpty();
        assertThat(availabilityEvents(adminId)).isEmpty();
    }

    @Test
    void anExistingProfileKeepsItsDataWhenTheCourierToggles() throws Exception {
        UUID courierId = UUID.randomUUID();
        UUID zoneId = UUID.randomUUID();
        profiles.save(new CourierProfile(courierId, "Existing Name", "+94771234567", VehicleType.VAN, "WP CA-1234", true,
                2, 5, zoneId, java.time.Instant.parse("2026-11-01T00:00:00Z")));

        mockMvc.perform(patch("/api/v1/courier/profile/availability").with(token(courierId, "COURIER", "Other Name"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"available\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fullName").value("Existing Name"))
                .andExpect(jsonPath("$.maxActiveDeliveries").value(5))
                .andExpect(jsonPath("$.activeDeliveries").value(2));

        assertThat(availabilityEvents(courierId)).singleElement().satisfies(event -> {
            assertThat(event.at("/data/available").asBoolean()).isFalse();
            assertThat(event.at("/data/zoneId").asText()).isEqualTo(zoneId.toString());
        });
    }

    @Test
    void twoFirstRequestsAtTheSameTimeCreateOneProfileAndBothSucceed() throws Exception {
        UUID courierId = UUID.randomUUID();
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            Callable<Integer> request = () -> {
                start.await();
                return mockMvc.perform(get("/api/v1/courier/profile").with(token(courierId, "COURIER", "Racer")))
                        .andReturn().getResponse().getStatus();
            };
            Future<Integer> first = pool.submit(request);
            Future<Integer> second = pool.submit(request);
            start.countDown();

            assertThat(first.get(30, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(second.get(30, TimeUnit.SECONDS)).isEqualTo(200);
        } finally {
            pool.shutdownNow();
        }

        assertThat(profiles.findAll().stream().filter(p -> p.getCourierId().equals(courierId))).hasSize(1);
        assertThat(availabilityEvents(courierId)).hasSize(1);
    }

    @Test
    void manyFirstRequestsAtOnceStillCreateOneProfileAndOneEventPerCourier() throws Exception {
        // The two-request test above depends on timing and passed by luck for a while; this one gives the race many chances.
        ExecutorService pool = Executors.newFixedThreadPool(8);
        try {
            for (int round = 0; round < 12; round++) {
                UUID courierId = UUID.randomUUID();
                CountDownLatch start = new CountDownLatch(1);
                List<Future<Integer>> responses = new java.util.ArrayList<>();
                for (int i = 0; i < 8; i++) {
                    responses.add(pool.submit(() -> {
                        start.await();
                        return mockMvc.perform(get("/api/v1/courier/profile").with(token(courierId, "COURIER", "Racer")))
                                .andReturn().getResponse().getStatus();
                    }));
                }
                start.countDown();
                for (Future<Integer> response : responses) {
                    assertThat(response.get(60, TimeUnit.SECONDS)).as("round %d", round).isEqualTo(200);
                }
                assertThat(profiles.findAll().stream().filter(p -> p.getCourierId().equals(courierId)))
                        .as("profiles in round %d", round).hasSize(1);
                assertThat(availabilityEvents(courierId)).as("events in round %d", round).hasSize(1);
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void eventsCanOnlyBeWrittenInsideATransaction() {
        CourierProfile profile = CourierProfile.createNew(UUID.randomUUID(), "x", null, null, null, 8, null,
                java.time.Instant.now());

        assertThatThrownBy(() -> outboxService.availabilityChanged(profile))
                .isInstanceOf(IllegalTransactionStateException.class);
    }
}
