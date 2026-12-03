package lk.swiftdrop.courier.event;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.courier.domain.OutboxEvent;
import lk.swiftdrop.courier.repository.OutboxEventRepository;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.ReturnedMessage;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class OutboxRelayTest {

    private final Instant now = Instant.parse("2026-11-18T05:30:00Z");
    private final OutboxEventRepository repository = mock(OutboxEventRepository.class);
    private final RabbitTemplate template = mock(RabbitTemplate.class);
    private final OutboxRelay relay = new OutboxRelay(repository, template, "swiftdrop.events",
            Clock.fixed(now, ZoneOffset.UTC), 200);

    private OutboxEvent event(String payload) {
        return new OutboxEvent(UUID.randomUUID(), UUID.randomUUID().toString(), "courier.availability.changed",
                UUID.randomUUID().toString(), payload, now.minusSeconds(5));
    }

    private void confirmAll() {
        doAnswer(call -> {
            ((CorrelationData) call.getArgument(3)).getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(anyString(), anyString(), any(Message.class), any(CorrelationData.class));
    }

    @Test
    void publishesPersistentJsonToTheEventsExchangeWithTheEventTypeAsRoutingKeyAndMarksItSent() {
        OutboxEvent first = event("{\"eventId\":\"1\"}");
        when(repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first));
        List<Message> sent = new ArrayList<>();
        doAnswer(call -> {
            sent.add(call.getArgument(2));
            ((CorrelationData) call.getArgument(3)).getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(eq("swiftdrop.events"), eq("courier.availability.changed"), any(Message.class),
                any(CorrelationData.class));

        relay.publishPending();

        assertThat(sent).singleElement().satisfies(message -> {
            assertThat(new String(message.getBody(), StandardCharsets.UTF_8)).isEqualTo("{\"eventId\":\"1\"}");
            assertThat(message.getMessageProperties().getContentType()).isEqualTo("application/json");
            assertThat(message.getMessageProperties().getDeliveryMode()).isEqualTo(MessageDeliveryMode.PERSISTENT);
            assertThat(message.getMessageProperties().getMessageId()).isEqualTo(first.getEventId());
        });
        assertThat(first.getSentAt()).isEqualTo(now);
        verify(repository).save(first);
    }

    @Test
    void publishesInTheOrderOfTheOutbox() {
        OutboxEvent first = event("{\"n\":1}");
        OutboxEvent second = event("{\"n\":2}");
        when(repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first, second));
        List<String> bodies = new ArrayList<>();
        doAnswer(call -> {
            bodies.add(new String(((Message) call.getArgument(2)).getBody(), StandardCharsets.UTF_8));
            ((CorrelationData) call.getArgument(3)).getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(anyString(), anyString(), any(Message.class), any(CorrelationData.class));

        relay.publishPending();

        assertThat(bodies).containsExactly("{\"n\":1}", "{\"n\":2}");
        assertThat(first.getSentAt()).isNotNull();
        assertThat(second.getSentAt()).isNotNull();
    }

    @Test
    void anEventTheBrokerDoesNotConfirmStaysUnsentAndHoldsBackTheOnesBehindIt() {
        OutboxEvent first = event("{\"n\":1}");
        OutboxEvent second = event("{\"n\":2}");
        when(repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first, second));
        doAnswer(call -> {
            ((CorrelationData) call.getArgument(3)).getFuture().complete(new CorrelationData.Confirm(false, "nack"));
            return null;
        }).when(template).send(anyString(), anyString(), any(Message.class), any(CorrelationData.class));

        relay.publishPending();

        assertThat(first.getSentAt()).isNull();
        assertThat(second.getSentAt()).isNull();
        verify(template, times(1)).send(anyString(), anyString(), any(Message.class), any(CorrelationData.class));
        verify(repository, never()).save(any());
    }

    @Test
    void anEventThatIsReturnedAsUnroutableIsNotMarkedSentEvenIfTheBrokerAcknowledgedIt() {
        OutboxEvent first = event("{\"n\":1}");
        when(repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first));
        doAnswer(call -> {
            CorrelationData data = call.getArgument(3);
            data.setReturned(new ReturnedMessage(call.getArgument(2), 312, "NO_ROUTE", "swiftdrop.events",
                    "courier.availability.changed"));
            data.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(anyString(), anyString(), any(Message.class), any(CorrelationData.class));

        relay.publishPending();

        assertThat(first.getSentAt()).isNull();
        verify(repository, never()).save(any());
    }

    @Test
    void noConfirmationWithinTheTimeoutLeavesTheEventUnsent() {
        OutboxEvent first = event("{\"n\":1}");
        when(repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first));

        relay.publishPending();

        assertThat(first.getSentAt()).isNull();
        verify(repository, never()).save(any());
    }

    @Test
    void aBrokerThatIsDownLeavesTheEventsUnsentAndDoesNotFail() {
        OutboxEvent first = event("{\"n\":1}");
        when(repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first));
        doThrow(new org.springframework.amqp.AmqpConnectException(new java.net.ConnectException()))
                .when(template).send(anyString(), anyString(), any(Message.class), any(CorrelationData.class));

        relay.publishPending();

        assertThat(first.getSentAt()).isNull();
        verify(repository, never()).save(any());
    }

    @Test
    void nothingIsPublishedWhenTheOutboxIsEmpty() {
        when(repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of());

        relay.publishPending();

        verifyNoInteractions(template);
    }

    @Test
    void anEventThatWasFailedIsPublishedByTheNextRound() {
        OutboxEvent first = event("{\"n\":1}");
        when(repository.findTop50BySentAtIsNullOrderByCreatedAtAsc()).thenReturn(List.of(first));
        relay.publishPending();
        assertThat(first.getSentAt()).isNull();

        confirmAll();
        relay.publishPending();

        assertThat(first.getSentAt()).isEqualTo(now);
    }
}
