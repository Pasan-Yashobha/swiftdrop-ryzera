package lk.swiftdrop.dispatch.config;

import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Declarables;
import org.springframework.amqp.core.DirectExchange;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Topology of the Dispatch service (see docs/events/catalogue.md and infra/rabbitmq/definitions.json). Messages are
 * published and consumed as raw JSON envelopes ({@code Message} bodies), never through a converter that would wrap an
 * already serialised envelope into a JSON string.
 */
@Configuration
public class RabbitConfig {

    public static final String TOPIC_EXCHANGE = "swiftdrop.events";
    public static final String DEAD_LETTER_EXCHANGE = "swiftdrop.dlx";

    public static final String COURIER_QUEUE = "dispatch.courier.q";
    public static final String COURIER_DLQ = "dispatch.courier.q.dlq";

    /** Parcel events that end an assignment, so that the courier's capacity is released. */
    public static final String PARCEL_QUEUE = "dispatch.parcel.q";
    public static final String PARCEL_DLQ = "dispatch.parcel.q.dlq";

    public static final String ROUTING_KEY_COURIER_AVAILABILITY = "courier.availability.changed";
    public static final String ROUTING_KEY_PARCEL_ASSIGNED = "parcel.assigned";
    public static final String ROUTING_KEY_PARCEL_REASSIGNED = "parcel.reassigned";
    public static final String ROUTING_KEY_PARCEL_DELIVERED = "parcel.status.delivered";
    public static final String ROUTING_KEY_PARCEL_FAILED = "parcel.status.failed";
    public static final String ROUTING_KEY_PARCEL_RESCHEDULED = "parcel.status.rescheduled";
    public static final String ROUTING_KEY_PARCEL_RETURNED = "parcel.status.returned";
    public static final String ROUTING_KEY_PARCEL_CANCELLED = "parcel.cancelled";

    @Bean
    public TopicExchange eventsExchange() {
        return new TopicExchange(TOPIC_EXCHANGE, true, false);
    }

    @Bean
    public DirectExchange deadLetterExchange() {
        return new DirectExchange(DEAD_LETTER_EXCHANGE, true, false);
    }

    @Bean
    public Queue courierWorkQueue() {
        return QueueBuilder.durable(COURIER_QUEUE)
                .deadLetterExchange(DEAD_LETTER_EXCHANGE)
                .deadLetterRoutingKey(COURIER_DLQ)
                .build();
    }

    @Bean
    public Queue courierDeadLetterQueue() {
        return QueueBuilder.durable(COURIER_DLQ).build();
    }

    @Bean
    public Binding courierBinding(Queue courierWorkQueue, TopicExchange eventsExchange) {
        return BindingBuilder.bind(courierWorkQueue).to(eventsExchange).with(ROUTING_KEY_COURIER_AVAILABILITY);
    }

    @Bean
    public Binding courierDlqBinding(Queue courierDeadLetterQueue, DirectExchange deadLetterExchange) {
        return BindingBuilder.bind(courierDeadLetterQueue).to(deadLetterExchange).with(COURIER_DLQ);
    }

    @Bean
    public Queue parcelWorkQueue() {
        return QueueBuilder.durable(PARCEL_QUEUE)
                .deadLetterExchange(DEAD_LETTER_EXCHANGE)
                .deadLetterRoutingKey(PARCEL_DLQ)
                .build();
    }

    @Bean
    public Queue parcelDeadLetterQueue() {
        return QueueBuilder.durable(PARCEL_DLQ).build();
    }

    @Bean
    public Declarables parcelBindings(Queue parcelWorkQueue, Queue parcelDeadLetterQueue,
                                      TopicExchange eventsExchange, DirectExchange deadLetterExchange) {
        return new Declarables(
                BindingBuilder.bind(parcelWorkQueue).to(eventsExchange).with(ROUTING_KEY_PARCEL_DELIVERED),
                BindingBuilder.bind(parcelWorkQueue).to(eventsExchange).with(ROUTING_KEY_PARCEL_FAILED),
                BindingBuilder.bind(parcelWorkQueue).to(eventsExchange).with(ROUTING_KEY_PARCEL_RESCHEDULED),
                BindingBuilder.bind(parcelWorkQueue).to(eventsExchange).with(ROUTING_KEY_PARCEL_RETURNED),
                BindingBuilder.bind(parcelWorkQueue).to(eventsExchange).with(ROUTING_KEY_PARCEL_CANCELLED),
                BindingBuilder.bind(parcelDeadLetterQueue).to(deadLetterExchange).with(PARCEL_DLQ));
    }
}
