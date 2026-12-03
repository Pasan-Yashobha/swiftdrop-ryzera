package lk.swiftdrop.identity.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** Migration V5: users that were soft-deleted before the fix release their email and Google id. */
class DeletedUserMigrationTest {

    @Test
    void usersDeletedBeforeTheMigrationReleaseTheirIdentifiers() {
        DataSource dataSource = new DriverManagerDataSource("jdbc:h2:mem:v5_migration"
                + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1", "sa", "");
        flyway(dataSource, MigrationVersion.fromVersion("4")).migrate(); // the schema as it was before the fix
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        UUID deleted = UUID.randomUUID();
        UUID active = UUID.randomUUID();
        insertUser(jdbc, deleted, "gone@example.com", "google-gone", true);
        insertUser(jdbc, active, "here@example.com", "google-here", false);

        flyway(dataSource, MigrationVersion.LATEST).migrate();

        Map<String, Object> gone = jdbc.queryForMap("select * from users where id = ?", deleted);
        assertThat(gone.get("email")).isEqualTo("deleted-" + deleted + "@deleted.invalid");
        assertThat(gone.get("google_id")).isNull();
        assertThat(gone.get("password_hash")).isNull();
        assertThat(gone.get("phone")).isNull();
        assertThat(gone.get("avatar_url")).isNull();
        assertThat(gone.get("full_name")).isEqualTo("Deleted user");
        assertThat(gone.get("deleted_at")).isNotNull();

        Map<String, Object> here = jdbc.queryForMap("select * from users where id = ?", active);
        assertThat(here.get("email")).isEqualTo("here@example.com");
        assertThat(here.get("google_id")).isEqualTo("google-here");
        assertThat(here.get("password_hash")).isEqualTo("hash");
        assertThat(here.get("full_name")).isEqualTo("Some Person");

        // the person who was deleted can register again with the same email and Google id
        insertUser(jdbc, UUID.randomUUID(), "gone@example.com", "google-gone", false);
        assertThat(jdbc.queryForObject("select count(*) from users where email = 'gone@example.com'", Integer.class))
                .isEqualTo(1);
    }

    private static Flyway flyway(DataSource dataSource, MigrationVersion target) {
        return Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").target(target).load();
    }

    private static void insertUser(JdbcTemplate jdbc, UUID id, String email, String googleId, boolean deleted) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        jdbc.update("""
                insert into users (id, full_name, email, phone, password_hash, google_id, avatar_url, role,
                                   failed_attempts, is_locked, locked_until, deleted_at, created_at, updated_at, version)
                values (?, 'Some Person', ?, '+94771234567', 'hash', ?, 'https://img.example.com/a.png', 'CUSTOMER',
                        0, false, null, ?, ?, ?, 0)
                """, id, email, googleId, deleted ? now : null, now, now);
    }
}
