package lk.swiftdrop.pricing.zone;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/** The demo data of the demo profile: loaded with the same Flyway locations as application-demo.yml. */
@DataJpaTest(properties = "spring.flyway.locations=classpath:db/migration,classpath:db/demo-seed")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers
class DemoSeedMigrationTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @DynamicPropertySource
    static void databaseProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void seedsZonesRateCardsAndNeighbours() {
        assertThat(count("select count(*) from zone where code in ('COLOMBO','KANDY','GALLE','JAFFNA')")).isEqualTo(4);
        assertThat(count("select count(*) from rate_card where active")).isEqualTo(16);
        assertThat(count("select count(*) from zone_neighbour")).isEqualTo(4);
        assertThat(count("select count(*) from rate_card r join zone o on o.id = r.origin_zone_id "
                + "join zone d on d.id = r.destination_zone_id where o.code = 'COLOMBO' and d.code = 'KANDY' "
                + "and r.express_multiplier = 1.50 and r.valid_to is null")).isEqualTo(1);
    }

    @Test
    void runningTheSeedAgainChangesNothing() throws Exception {
        String seed = new String(new ClassPathResource("db/demo-seed/V9__demo_zones_and_rate_cards.sql")
                .getInputStream().readAllBytes(), StandardCharsets.UTF_8);

        jdbc.execute(seed);

        assertThat(count("select count(*) from zone")).isEqualTo(4);
        assertThat(count("select count(*) from rate_card")).isEqualTo(16);
        assertThat(count("select count(*) from zone_neighbour")).isEqualTo(4);
    }

    private int count(String sql) {
        return jdbc.queryForObject(sql, Integer.class);
    }
}
