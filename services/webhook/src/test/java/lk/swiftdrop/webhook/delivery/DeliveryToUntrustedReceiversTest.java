package lk.swiftdrop.webhook.delivery;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;
import lk.swiftdrop.webhook.testsupport.AbstractIntegrationTest;
import lk.swiftdrop.webhook.testsupport.Envelopes;
import lk.swiftdrop.webhook.testsupport.TestHttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** What a receiver answers is not under our control; the delivery must be recorded whatever it is. */
class DeliveryToUntrustedReceiversTest extends AbstractIntegrationTest {

    private static final String NUL = String.valueOf((char) 0);

    @Autowired
    private WebhookDeliveryAttemptRepository attempts;

    @Test
    void aReceiverThatAnswersWithANulByteIsRecordedOnceAndNotSentAgain() throws Exception {
        UUID merchantId = newMerchant();
        try (TestHttpServer receiver = TestHttpServer.responding(200, "received" + NUL + "ok")) {
            MERCHANT_SERVICE.webhook(merchantId, receiver.url(), SECRET);

            consume(Envelopes.parcelDelivered("e-nul", merchantId));

            WebhookDelivery delivery = onlyDelivery();
            assertThat(delivery.getStatus()).isEqualTo(DeliveryStatus.DELIVERED);
            assertThat(delivery.getAttempts()).isEqualTo(1);
            assertThat(delivery.getResponseSnippet()).doesNotContain(NUL).startsWith("received").endsWith("ok");
            List<WebhookDeliveryAttempt> log = attempts.findAll();
            assertThat(log).singleElement().satisfies(attempt -> {
                assertThat(attempt.getOutcome()).isEqualTo(AttemptOutcome.SUCCESS);
                assertThat(attempt.getResponseSnippet()).doesNotContain(NUL);
            });
            assertThat(receiver.requests()).hasSize(1);
        }
    }
}
