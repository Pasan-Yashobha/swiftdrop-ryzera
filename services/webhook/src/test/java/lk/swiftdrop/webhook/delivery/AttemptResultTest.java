package lk.swiftdrop.webhook.delivery;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

/** M-29: whatever the receiver answers, the attempt must be storable in PostgreSQL. */
class AttemptResultTest {

    private static final String NUL = String.valueOf((char) 0);

    @Test
    void nulCharactersOfTheResponseSnippetAreReplaced() {
        AttemptResult result = new AttemptResult(AttemptResult.Kind.SUCCESS, 200, 12, null,
                "a" + NUL + "b" + NUL + NUL + "c", null);

        assertThat(result.responseSnippet()).isEqualTo("a" + AttemptResult.NUL_REPLACEMENT + "b"
                + AttemptResult.NUL_REPLACEMENT + AttemptResult.NUL_REPLACEMENT + "c");
        assertThat(result.responseSnippet()).doesNotContain(NUL);
    }

    @Test
    void aSnippetWithoutNulAndAMissingSnippetAreLeftAlone() {
        assertThat(new AttemptResult(AttemptResult.Kind.SUCCESS, 200, 1, null, "{\"ok\":true}", null).responseSnippet())
                .isEqualTo("{\"ok\":true}");
        assertThat(new AttemptResult(AttemptResult.Kind.SUCCESS, 204, 1, null, null, null).responseSnippet()).isNull();
        assertThat(new AttemptResult(AttemptResult.Kind.SUCCESS, 204, 1, null, "", null).responseSnippet()).isEmpty();
    }

    @Test
    void theReplacementSurvivesCopying() {
        AttemptResult result = new AttemptResult(AttemptResult.Kind.TEMPORARY, 500, 1, "HTTP 500", "x" + NUL, null)
                .withRequestHeaders(Map.of("X-Test", "1"));

        assertThat(result.responseSnippet()).doesNotContain(NUL);
        assertThat(result.requestHeaders()).containsEntry("X-Test", "1");
    }

    @Test
    void theClassifiedAnswerOfASenderIsSanitisedToo() {
        assertThat(WebhookSender.classify(200, 5, "ok" + NUL).responseSnippet()).doesNotContain(NUL);
        assertThat(WebhookSender.classify(503, 5, NUL).responseSnippet()).doesNotContain(NUL);
    }
}
