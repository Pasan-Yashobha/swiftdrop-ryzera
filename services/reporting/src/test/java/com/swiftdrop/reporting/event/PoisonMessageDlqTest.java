package com.swiftdrop.reporting.event;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.swiftdrop.reporting.common.ParcelFactNotFoundException;
import com.swiftdrop.reporting.config.AppProperties;
import com.swiftdrop.reporting.config.RabbitMqConfig;
import com.swiftdrop.reporting.dto.EventEnvelope;
import com.swiftdrop.reporting.service.EventHandlerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.support.ListenerExecutionFailedException;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.dao.DataAccessResourceFailureException;

import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * H-10: one bad message must neither loop forever nor block the queue. The consumer is exercised the way the
 * listener container runs it: through the retry interceptor of {@link RabbitMqConfig}. When that interceptor gives
 * up it throws {@link AmqpRejectAndDontRequeueException}, which makes the container reject the message without
 * requeue, so the broker moves it to reporting.dlq (checked against a real broker in
 * {@link PoisonMessageBrokerTest}).
 */
@ExtendWith(MockitoExtension.class)
class PoisonMessageDlqTest {

    /** What the container calls on the (advised) listener: the channel first, then the message. */
    public interface ListenerInvocation {
        void invoke(Object channel, Message message);
    }

    @Mock
    private EventHandlerService eventHandlerService;

    private ReportingEventConsumer consumer;

    @BeforeEach
    void setUp() {
        ObjectMapper objectMapper = new ObjectMapper();
        objectMapper.registerModule(new JavaTimeModule());
        consumer = new ReportingEventConsumer(objectMapper, eventHandlerService);
    }

    private static AppProperties.Retry retry(int maxAttempts, long initialMs, double multiplier, long maxMs) {
        AppProperties.Retry retry = new AppProperties.Retry();
        retry.setMaxAttempts(maxAttempts);
        retry.setInitialIntervalMs(initialMs);
        retry.setMultiplier(multiplier);
        retry.setMaxIntervalMs(maxMs);
        return retry;
    }

    private ListenerInvocation container(AppProperties.Retry retry) {
        ProxyFactory factory = new ProxyFactory((ListenerInvocation) (channel, message) -> consumer.onMessage(message));
        factory.addAdvice(RabbitMqConfig.retryInterceptor(retry));
        return (ListenerInvocation) factory.getProxy();
    }

    private static Message message(String eventType, UUID parcelId) {
        String json = """
                {
                  "eventId": "%s",
                  "eventType": "%s",
                  "occurredAt": "2026-11-05T09:40:00Z",
                  "data": { "parcelId": "%s" }
                }
                """.formatted(UUID.randomUUID(), eventType, parcelId);
        return new Message(json.getBytes(StandardCharsets.UTF_8), new MessageProperties());
    }

    private static void assertDeadLettered(Throwable thrown) {
        // the container rejects without requeue when it sees this cause
        assertThat(thrown).isInstanceOf(ListenerExecutionFailedException.class)
                .hasCauseInstanceOf(AmqpRejectAndDontRequeueException.class);
    }

    @Test
    @DisplayName("T5: Poison message (missing eventId) is dead-lettered at once and the queue keeps working")
    void testT5PoisonMessageLandsInDlqAndQueueKeepsWorking() {
        ListenerInvocation listener = container(retry(4, 1, 2.0, 5));
        String poisonJson = """
                {
                  "eventType": "parcel.status.delivered",
                  "occurredAt": "2026-11-05T09:40:00Z",
                  "data": { "parcelId": "55555555-5555-5555-5555-555555555555" }
                }
                """;
        Message poison = new Message(poisonJson.getBytes(StandardCharsets.UTF_8), new MessageProperties());
        when(eventHandlerService.handle(any(EventEnvelope.class))).thenReturn(true);

        // 1. Poison message: rejected without requeue (goes to reporting.dlq), never handed to the handler
        assertThatThrownBy(() -> listener.invoke(null, poison)).satisfies(PoisonMessageDlqTest::assertDeadLettered);
        verify(eventHandlerService, never()).handle(any());

        // 2. Queue keeps working: the next valid message is handled and acknowledged
        assertThatCode(() -> listener.invoke(null, message("parcel.status.delivered", UUID.randomUUID())))
                .doesNotThrowAnyException();
        verify(eventHandlerService, times(1)).handle(any(EventEnvelope.class));
    }

    @Test
    @DisplayName("A message that keeps failing is tried max-attempts times, then dead-lettered instead of looping")
    void keepsFailingThenDeadLettered() {
        ListenerInvocation listener = container(retry(3, 1, 2.0, 5));
        when(eventHandlerService.handle(any(EventEnvelope.class)))
                .thenThrow(new IllegalStateException("constraint exploded"));

        assertThatThrownBy(() -> listener.invoke(null, message("parcel.created", UUID.randomUUID())))
                .satisfies(PoisonMessageDlqTest::assertDeadLettered);

        verify(eventHandlerService, times(3)).handle(any(EventEnvelope.class));
    }

    @Test
    @DisplayName("A status event whose parcel.created never arrives is retried 3 times, then dead-lettered")
    void missingParcelFactIsRetriedThenDeadLettered() {
        UUID parcelId = UUID.randomUUID();
        ListenerInvocation listener = container(retry(4, 1, 2.0, 5));
        when(eventHandlerService.handle(any(EventEnvelope.class))).thenThrow(new ParcelFactNotFoundException(parcelId));

        assertThatThrownBy(() -> listener.invoke(null, message("parcel.status.delivered", parcelId)))
                .satisfies(PoisonMessageDlqTest::assertDeadLettered);

        verify(eventHandlerService, times(4)).handle(any(EventEnvelope.class));
    }

    @Test
    @DisplayName("A temporary failure is retried and the message is processed once the cause is gone")
    void temporaryFailureIsRetriedUntilItSucceeds() {
        ListenerInvocation listener = container(retry(4, 1, 2.0, 5));
        when(eventHandlerService.handle(any(EventEnvelope.class)))
                .thenThrow(new DataAccessResourceFailureException("database unavailable"))
                .thenThrow(new ParcelFactNotFoundException(UUID.randomUUID()))
                .thenReturn(true);

        assertThatCode(() -> listener.invoke(null, message("parcel.status.picked_up", UUID.randomUUID())))
                .doesNotThrowAnyException();

        verify(eventHandlerService, times(3)).handle(any(EventEnvelope.class));
    }

    @Test
    @DisplayName("An event without a usable parcel id or with a broken time zone can never succeed: no retries")
    void failuresThatCanNeverSucceedAreNotRetried() {
        ListenerInvocation listener = container(retry(4, 1, 2.0, 5));
        when(eventHandlerService.handle(any(EventEnvelope.class)))
                .thenThrow(new IllegalArgumentException("no valid parcelId"))
                .thenThrow(new DateTimeException("Unknown time zone"));

        assertThatThrownBy(() -> listener.invoke(null, message("parcel.created", UUID.randomUUID())))
                .satisfies(PoisonMessageDlqTest::assertDeadLettered);
        assertThatThrownBy(() -> listener.invoke(null, message("parcel.created", UUID.randomUUID())))
                .satisfies(PoisonMessageDlqTest::assertDeadLettered);

        verify(eventHandlerService, times(2)).handle(any(EventEnvelope.class));
    }

    @Test
    @DisplayName("Waits between attempts grow exponentially (30 ms, 60 ms, 120 ms)")
    void backOffGrowsExponentially() {
        ListenerInvocation listener = container(retry(4, 30, 2.0, 1_000));
        when(eventHandlerService.handle(any(EventEnvelope.class))).thenThrow(new IllegalStateException("boom"));

        long start = System.nanoTime();
        assertThatThrownBy(() -> listener.invoke(null, message("parcel.created", UUID.randomUUID())))
                .satisfies(PoisonMessageDlqTest::assertDeadLettered);
        long elapsedMs = (System.nanoTime() - start) / 1_000_000;

        assertThat(elapsedMs).as("30 + 60 + 120 ms of back-off").isGreaterThanOrEqualTo(190);
        verify(eventHandlerService, times(4)).handle(any(EventEnvelope.class));
    }

    @Test
    @DisplayName("The back-off never exceeds the configured maximum")
    void backOffIsCapped() {
        ListenerInvocation listener = container(retry(4, 50, 100.0, 60));
        when(eventHandlerService.handle(any(EventEnvelope.class))).thenThrow(new IllegalStateException("boom"));

        long start = System.nanoTime();
        assertThatThrownBy(() -> listener.invoke(null, message("parcel.created", UUID.randomUUID())))
                .satisfies(PoisonMessageDlqTest::assertDeadLettered);
        long elapsedMs = (System.nanoTime() - start) / 1_000_000;

        // 50 + 60 + 60 ms; uncapped it would be 50 + 5000 + 500000 ms
        assertThat(elapsedMs).isLessThan(2_000);
    }

    @Test
    @DisplayName("At least one attempt is made even if the configuration says 0")
    void atLeastOneAttempt() {
        ListenerInvocation listener = container(retry(0, 1, 2.0, 5));
        when(eventHandlerService.handle(any(EventEnvelope.class))).thenThrow(new IllegalStateException("boom"));

        assertThatThrownBy(() -> listener.invoke(null, message("parcel.created", UUID.randomUUID())))
                .satisfies(PoisonMessageDlqTest::assertDeadLettered);

        verify(eventHandlerService, times(1)).handle(any(EventEnvelope.class));
    }

    @Test
    @DisplayName("Default policy: 4 attempts, 0.5 s start, doubling, at most 5 s")
    void defaults() {
        AppProperties.Retry defaults = new AppProperties().getRetry();

        assertThat(defaults.getMaxAttempts()).isEqualTo(4);
        assertThat(defaults.getInitialIntervalMs()).isEqualTo(500);
        assertThat(defaults.getMultiplier()).isEqualTo(2.0);
        assertThat(defaults.getMaxIntervalMs()).isEqualTo(5_000);
    }
}
