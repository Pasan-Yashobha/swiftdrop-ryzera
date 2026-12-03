package lk.swiftdrop.dispatch.service;

import java.io.IOException;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Supplier;
import lk.swiftdrop.dispatch.common.ApiException;
import lk.swiftdrop.dispatch.common.ErrorCode;
import lk.swiftdrop.dispatch.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Service to manage Server-Sent Events (SSE) connections for Dispatcher Consoles.
 * Broadcasts assignment and workload updates in real-time. The number of open connections is capped.
 */
@Service
public class SseEmitterService {

    private static final Logger log = LoggerFactory.getLogger(SseEmitterService.class);
    private static final long SSE_TIMEOUT_MS = 60 * 60 * 1000L; // 1 hour

    private final List<SseEmitter> emitters = new CopyOnWriteArrayList<>();
    private final int maxEmitters;

    public SseEmitterService(AppProperties properties) {
        this.maxEmitters = properties.dispatch() != null ? properties.dispatch().streamMaxEmitters() : 100;
    }

    public SseEmitter subscribe() {
        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        synchronized (emitters) {
            if (emitters.size() >= maxEmitters) {
                log.warn("Rejecting a dispatch stream connection: {} are open already", emitters.size());
                throw new ApiException(ErrorCode.RATE_LIMITED,
                        "Too many live dispatch connections are open. Close another console and try again");
            }
            emitters.add(emitter);
        }

        emitter.onCompletion(() -> {
            log.debug("SSE connection completed");
            emitters.remove(emitter);
        });
        emitter.onTimeout(() -> {
            log.debug("SSE connection timed out");
            emitters.remove(emitter);
        });
        emitter.onError(e -> {
            log.debug("SSE connection error: {}", e.getMessage());
            emitters.remove(emitter);
        });

        // Send an initial connected handshake event
        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data("Connected to SwiftDrop Dispatch Stream", MediaType.TEXT_PLAIN));
        } catch (IOException e) {
            emitters.remove(emitter);
        }

        return emitter;
    }

    /** The consoles listen for the event names assignment.created, assignment.reassigned and workload.changed. */
    public void broadcast(String eventName, Object data) {
        sendToAll(() -> SseEmitter.event()
                .name(eventName)
                .data(data, MediaType.APPLICATION_JSON));
    }

    /** A comment line now and then keeps proxies (nginx, the gateway) from closing an idle stream. */
    @Scheduled(fixedDelayString = "${swiftdrop.dispatch.stream-heartbeat-interval-ms:20000}")
    public void heartbeat() {
        sendToAll(() -> SseEmitter.event().comment("keep-alive"));
    }

    private void sendToAll(Supplier<SseEmitter.SseEventBuilder> event) {
        List<SseEmitter> deadEmitters = new CopyOnWriteArrayList<>();

        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(event.get());
            } catch (Exception ex) {
                deadEmitters.add(emitter);
            }
        }

        emitters.removeAll(deadEmitters);
    }

    public int getActiveClientCount() {
        return emitters.size();
    }
}
