package lk.swiftdrop.courier.event;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

/** The relay is part of the application unless it is switched off (the test profile switches it off). */
@SpringBootTest
@ActiveProfiles("test")
@TestPropertySource(properties = "swiftdrop.outbox.relay-enabled=true")
class OutboxRelayWiringTest {

    @Autowired
    private ApplicationContext context;

    @Test
    void theRelayIsCreatedWithTheDefaultSettings() {
        assertThat(context.getBeansOfType(OutboxRelay.class)).hasSize(1);
    }
}
