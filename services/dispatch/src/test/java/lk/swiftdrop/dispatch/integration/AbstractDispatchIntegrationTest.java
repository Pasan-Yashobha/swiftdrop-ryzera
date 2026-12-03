package lk.swiftdrop.dispatch.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import lk.swiftdrop.dispatch.config.RabbitConfig;
import lk.swiftdrop.dispatch.domain.CourierWorkload;
import lk.swiftdrop.dispatch.repository.AssignmentRepository;
import lk.swiftdrop.dispatch.repository.CourierWorkloadRepository;
import lk.swiftdrop.dispatch.repository.OutboxEventRepository;
import lk.swiftdrop.dispatch.service.AssignmentService;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer.Request;
import lk.swiftdrop.dispatch.testsupport.StubHttpServer.Response;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitAdmin;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.containers.RabbitMQContainer;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

/**
 * The whole service against a real PostgreSQL 16 (the real Flyway migrations, including the partial unique index on
 * active assignments) and a real RabbitMQ, with a stub standing in for the internal API of the Parcel service. The
 * containers and the Spring context are shared by all subclasses. Skipped when Docker is not available.
 */
@SpringBootTest(properties = {
        "swiftdrop.outbox.poll-interval-ms=3600000",
        "swiftdrop.security.jwks-uri=http://localhost:9/.well-known/jwks.json",
        "spring.rabbitmq.listener.simple.retry.initial-interval=100ms"
})
@Testcontainers(disabledWithoutDocker = true)
abstract class AbstractDispatchIntegrationTest {

    static final String INTERNAL_TOKEN = "it-internal-token";
    static final UUID DISPATCHER = UUID.randomUUID();

    /** Started once per JVM, on first use. */
    static final class Infrastructure {
        static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>(DockerImageName.parse("postgres:16-alpine"));
        static final RabbitMQContainer RABBIT = new RabbitMQContainer(DockerImageName.parse("rabbitmq:3.13-management-alpine"));
        static final StubHttpServer PARCEL = StubHttpServer.start();

        static {
            POSTGRES.start();
            RABBIT.start();
        }

        private Infrastructure() {
        }
    }

    @Autowired
    protected AssignmentService assignmentService;
    @Autowired
    protected AssignmentRepository assignmentRepository;
    @Autowired
    protected CourierWorkloadRepository workloadRepository;
    @Autowired
    protected OutboxEventRepository outboxRepository;
    @Autowired
    protected RabbitTemplate rabbitTemplate;
    @Autowired
    protected RabbitAdmin rabbitAdmin;
    @Autowired
    protected ObjectMapper objectMapper;

    @DynamicPropertySource
    static void infrastructure(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", Infrastructure.POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", Infrastructure.POSTGRES::getUsername);
        registry.add("spring.datasource.password", Infrastructure.POSTGRES::getPassword);
        registry.add("spring.rabbitmq.host", Infrastructure.RABBIT::getHost);
        registry.add("spring.rabbitmq.port", Infrastructure.RABBIT::getAmqpPort);
        registry.add("spring.rabbitmq.username", Infrastructure.RABBIT::getAdminUsername);
        registry.add("spring.rabbitmq.password", Infrastructure.RABBIT::getAdminPassword);
        registry.add("swiftdrop.integration.parcel-service-url", Infrastructure.PARCEL::baseUrl);
        registry.add("swiftdrop.integration.pricing-service-url", Infrastructure.PARCEL::baseUrl);
        registry.add("swiftdrop.integration.internal-token", () -> INTERNAL_TOKEN);
    }

    @BeforeEach
    void cleanState() {
        assignmentRepository.deleteAllInBatch();
        workloadRepository.deleteAllInBatch();
        outboxRepository.deleteAllInBatch();
        Infrastructure.PARCEL.clearRequests();
        Infrastructure.PARCEL.respondWith(AbstractDispatchIntegrationTest::parcelAcceptsAssignments);
        rabbitAdmin.purgeQueue(RabbitConfig.COURIER_DLQ, false);
        rabbitAdmin.purgeQueue(RabbitConfig.PARCEL_DLQ, false);
    }

    /** What Parcel does: 401 without its internal token, 204 for the status PATCH, an empty queue otherwise. */
    static Response parcelAcceptsAssignments(Request request) {
        if (!INTERNAL_TOKEN.equals(request.header("X-Internal-Token"))) {
            return Response.json(401, "{\"code\":\"UNAUTHENTICATED\"}");
        }
        return request.method().equals("PATCH") ? Response.noContent() : Response.json(200, "[]");
    }

    protected CourierWorkload courier(UUID courierId, int activeDeliveries) {
        return workloadRepository.save(new CourierWorkload(courierId, null, activeDeliveries, 8, true, null));
    }

    protected CourierWorkload workload(UUID courierId) {
        return workloadRepository.findById(courierId).orElseThrow();
    }

    /** Publishes a raw JSON message to the events exchange, like the other services do. */
    protected void publish(String routingKey, String json) {
        Message message = MessageBuilder.withBody(json.getBytes(StandardCharsets.UTF_8))
                .setContentType(MessageProperties.CONTENT_TYPE_JSON)
                .build();
        rabbitTemplate.send(RabbitConfig.TOPIC_EXCHANGE, routingKey, message);
    }

    protected String readBody(Message message) {
        return new String(message.getBody(), StandardCharsets.UTF_8);
    }
}
