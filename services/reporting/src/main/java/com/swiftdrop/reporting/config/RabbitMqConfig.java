package com.swiftdrop.reporting.config;

import org.aopalliance.intercept.MethodInterceptor;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.config.RetryInterceptorBuilder;
import org.springframework.amqp.rabbit.config.SimpleRabbitListenerContainerFactory;
import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.rabbit.retry.RejectAndDontRequeueRecoverer;
import org.springframework.boot.autoconfigure.amqp.SimpleRabbitListenerContainerFactoryConfigurer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.retry.policy.SimpleRetryPolicy;

import java.time.DateTimeException;
import java.util.Map;

/**
 * Declares all RabbitMQ infrastructure for the reporting service:
 *
 * <pre>
 *  swiftdrop.events (topic exchange)
 *       └─ parcel.#                    ──► reporting.q  ──► (this service)
 *       └─ courier.availability.changed ──►
 *
 *  swiftdrop.dlx (direct exchange, dead-letter exchange)
 *       └─ reporting.dlq  (rejected / unroutable messages land here)
 * </pre>
 *
 * The listener container retries a failing message a bounded number of times with exponential back-off and then
 * rejects it without requeue, so it ends up in {@code reporting.dlq} instead of looping on {@code reporting.q}.
 */
@Configuration
public class RabbitMqConfig {

    public static final String LISTENER_FACTORY = "reportingListenerContainerFactory";

    private final AppProperties props;

    public RabbitMqConfig(AppProperties props) {
        this.props = props;
    }

    // ── Dead-letter infrastructure ───────────────────────────────────────

    @Bean
    public DirectExchange deadLetterExchange() {
        return ExchangeBuilder.directExchange(props.getExchanges().getDlx())
                .durable(true).build();
    }

    @Bean
    public Queue deadLetterQueue() {
        return QueueBuilder.durable(props.getQueues().getDlq()).build();
    }

    @Bean
    public Binding deadLetterBinding() {
        return BindingBuilder.bind(deadLetterQueue())
                .to(deadLetterExchange())
                .with(props.getQueues().getDlq());
    }

    // ── Main exchange ────────────────────────────────────────────────────

    @Bean
    public TopicExchange eventsExchange() {
        return ExchangeBuilder.topicExchange(props.getExchanges().getEvents())
                .durable(true).build();
    }

    // ── Main reporting queue (with DLX configured) ───────────────────────

    @Bean
    public Queue reportingQueue() {
        return QueueBuilder.durable(props.getQueues().getMain())
                .withArgument("x-dead-letter-exchange", props.getExchanges().getDlx())
                .withArgument("x-dead-letter-routing-key", props.getQueues().getDlq())
                .build();
    }

    // ── Bindings: parcel.# and courier.availability.changed ─────────────

    @Bean
    public Binding parcelBinding() {
        return BindingBuilder.bind(reportingQueue())
                .to(eventsExchange())
                .with("parcel.#");
    }

    @Bean
    public Binding courierAvailabilityBinding() {
        return BindingBuilder.bind(reportingQueue())
                .to(eventsExchange())
                .with("courier.availability.changed");
    }

    // ── Listener container: bounded retry with back-off, then the dead-letter queue ──

    @Bean(LISTENER_FACTORY)
    public SimpleRabbitListenerContainerFactory reportingListenerContainerFactory(
            SimpleRabbitListenerContainerFactoryConfigurer configurer, ConnectionFactory connectionFactory) {
        SimpleRabbitListenerContainerFactory factory = new SimpleRabbitListenerContainerFactory();
        configurer.configure(factory, connectionFactory);
        factory.setDefaultRequeueRejected(false);
        factory.setAdviceChain(retryInterceptor(props.getRetry()));
        return factory;
    }

    public static MethodInterceptor retryInterceptor(AppProperties.Retry retry) {
        return RetryInterceptorBuilder.stateless()
                .retryPolicy(retryPolicy(retry.getMaxAttempts()))
                .backOffOptions(retry.getInitialIntervalMs(), retry.getMultiplier(), retry.getMaxIntervalMs())
                .recoverer(new RejectAndDontRequeueRecoverer())
                .build();
    }

    /**
     * At least one attempt. Everything is retried (a status event may simply have overtaken parcel.created, the
     * database may be briefly unavailable) except what can never succeed: a message rejected on purpose, an event
     * without a usable id, a wrongly configured time zone.
     */
    static SimpleRetryPolicy retryPolicy(int maxAttempts) {
        return new SimpleRetryPolicy(Math.max(1, maxAttempts), Map.of(
                AmqpRejectAndDontRequeueException.class, false,
                IllegalArgumentException.class, false,
                DateTimeException.class, false), true, true);
    }
}
