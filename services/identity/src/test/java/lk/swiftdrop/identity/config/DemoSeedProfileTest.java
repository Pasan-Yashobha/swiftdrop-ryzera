package lk.swiftdrop.identity.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.autoconfigure.flyway.FlywayAutoConfiguration;
import org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration;
import org.springframework.boot.autoconfigure.jdbc.JdbcTemplateAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.assertj.AssertableApplicationContext;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * The demo accounts (Flyway V2 and V3, location db/dev-seed) exist only with the dev profile. Starts Flyway with the
 * real application.yml / application-dev.yml on an in-memory database (everything else of the service is left out).
 */
class DemoSeedProfileTest {

    private static final List<String> DEMO_ACCOUNTS = List.of(
            "admin@swiftdrop.com", "merchant@swiftdrop.com", "courier@swiftdrop.com", "customer@swiftdrop.com");

    @Test
    void withoutTheDevProfileThereAreNoDemoAccounts() {
        runner("seed_default").run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(demoAccounts(context)).isEmpty();
            // the schema migrations ran, the two seed migrations did not
            assertThat(appliedVersions(context)).contains("1", "4").doesNotContain("2", "3");
        });
    }

    @Test
    void theDevProfileCreatesTheDemoAccounts() {
        runner("seed_dev", "dev").run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(demoAccounts(context)).containsExactlyInAnyOrderElementsOf(DEMO_ACCOUNTS);
            assertThat(appliedVersions(context)).contains("1", "2", "3", "4");
        });
    }

    @Test
    void aDatabaseThatAlreadyHasTheDemoAccountsStillStartsWithoutTheDevProfile() {
        runner("seed_upgrade", "dev").run(context -> assertThat(demoAccounts(context)).hasSize(4));

        runner("seed_upgrade").run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(demoAccounts(context)).hasSize(4);
        });
    }

    @Test
    void aDatabaseCreatedWithoutTheDevProfileGetsTheDemoAccountsWhenTheDevProfileIsUsedLater() {
        runner("seed_later").run(context -> assertThat(demoAccounts(context)).isEmpty());

        runner("seed_later", "dev").run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(demoAccounts(context)).containsExactlyInAnyOrderElementsOf(DEMO_ACCOUNTS);
        });
    }

    private static ApplicationContextRunner runner(String database, String... profiles) {
        return new ApplicationContextRunner()
                .withInitializer(context -> context.getEnvironment().setActiveProfiles(profiles))
                .withInitializer(new ConfigDataApplicationContextInitializer())
                .withConfiguration(AutoConfigurations.of(DataSourceAutoConfiguration.class,
                        JdbcTemplateAutoConfiguration.class, FlywayAutoConfiguration.class))
                .withPropertyValues(
                        "spring.datasource.url=jdbc:h2:mem:" + database
                                + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
                        "spring.datasource.username=sa",
                        "spring.datasource.password=");
    }

    private static List<String> demoAccounts(AssertableApplicationContext context) {
        return context.getBean(JdbcTemplate.class)
                .queryForList("select email from users where email like '%@swiftdrop.com'", String.class);
    }

    private static List<String> appliedVersions(AssertableApplicationContext context) {
        return context.getBean(JdbcTemplate.class).queryForList(
                "select \"version\" from \"flyway_schema_history\" where \"success\" = true and \"version\" is not null "
                        + "order by \"installed_rank\"", String.class);
    }
}
