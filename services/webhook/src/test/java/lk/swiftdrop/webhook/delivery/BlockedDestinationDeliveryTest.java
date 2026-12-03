package lk.swiftdrop.webhook.delivery;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;
import lk.swiftdrop.webhook.testsupport.AbstractIntegrationTest;
import lk.swiftdrop.webhook.testsupport.Envelopes;
import lk.swiftdrop.webhook.testsupport.TestHttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

/**
 * M-28 through the whole delivery path with the production setting (private hosts not allowed): a webhook that points
 * at a loopback address is not delivered, is not retried, is recorded as failed and the merchant is told.
 */
@TestPropertySource(properties = "swiftdrop.delivery.allow-private-hosts=false")
class BlockedDestinationDeliveryTest extends AbstractIntegrationTest {

    @Autowired
    private WebhookDeliveryAttemptRepository attempts;

    @Test
    void aWebhookThatPointsIntoTheInternalNetworkIsNotDeliveredAndNotRetried() throws Exception {
        UUID merchantId = newMerchant();
        try (TestHttpServer receiver = TestHttpServer.responding(200, "{}")) {
            // the receiver listens on 127.0.0.1: exactly what a merchant could use to reach our own services
            MERCHANT_SERVICE.webhook(merchantId, receiver.url(), SECRET);

            consume(Envelopes.parcelDelivered("e-ssrf", merchantId));

            assertThat(receiver.requests()).isEmpty();
            WebhookDelivery delivery = onlyDelivery();
            assertThat(delivery.getStatus()).isEqualTo(DeliveryStatus.FAILED);
            assertThat(delivery.getError()).isEqualTo("destination not allowed");
            assertThat(delivery.getAttempts()).isEqualTo(1);
            assertThat(delivery.getLastHttpStatus()).isNull();
            assertThat(attempts.findAll()).singleElement()
                    .satisfies(attempt -> assertThat(attempt.getOutcome()).isEqualTo(AttemptOutcome.FAILED));
            assertThat(publishedTo("swiftdrop.webhook.delay")).isEmpty();
            List<String> routingKeys = publishedTo("swiftdrop.events").stream().map(Published::routingKey).toList();
            assertThat(routingKeys).contains("webhook.delivery.exhausted");
        }
    }
}
