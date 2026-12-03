package lk.swiftdrop.identity.config;

import org.springframework.amqp.core.ExchangeBuilder;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** The topic exchange all SwiftDrop events are published to (declared on the broker when the first connection opens). */
@Configuration
public class RabbitConfig {

    @Bean
    TopicExchange eventsExchange(EventProperties properties) {
        return ExchangeBuilder.topicExchange(properties.events().exchange()).durable(true).build();
    }
}
