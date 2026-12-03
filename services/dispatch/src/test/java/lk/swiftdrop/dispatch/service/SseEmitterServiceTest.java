package lk.swiftdrop.dispatch.service;

import java.util.Map;
import lk.swiftdrop.dispatch.common.ApiException;
import lk.swiftdrop.dispatch.common.ErrorCode;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SseEmitterServiceTest {

    private final SseEmitterService sseEmitterService = new SseEmitterService(TestProperties.dispatchDefaults());

    @Test
    @DisplayName("Subscribe returns valid non-null SseEmitter and broadcast delivers without error")
    void subscribeAndBroadcast() {
        SseEmitter emitter = sseEmitterService.subscribe();
        assertThat(emitter).isNotNull();

        assertThatCode(() -> sseEmitterService.broadcast("parcel.assigned", Map.of("key", "val")))
                .doesNotThrowAnyException();
        assertThat(sseEmitterService.getActiveClientCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("The keep-alive also notices closed connections and frees their place")
    void heartbeatDropsClosedConnections() {
        SseEmitter emitter = sseEmitterService.subscribe();
        assertThat(sseEmitterService.getActiveClientCount()).isEqualTo(1);

        sseEmitterService.heartbeat();
        assertThat(sseEmitterService.getActiveClientCount()).isEqualTo(1);

        emitter.complete();
        sseEmitterService.heartbeat();

        assertThat(sseEmitterService.getActiveClientCount()).isZero();
    }

    @Test
    @DisplayName("The number of concurrent emitters is capped (429), and a closed connection frees its place")
    void concurrentEmittersAreCapped() {
        SseEmitterService limited = new SseEmitterService(TestProperties.withStreamLimits(2, 60));
        SseEmitter first = limited.subscribe();
        limited.subscribe();

        assertThatThrownBy(limited::subscribe).isInstanceOfSatisfying(ApiException.class, ex -> {
            assertThat(ex.code()).isEqualTo(ErrorCode.RATE_LIMITED);
            assertThat(ex.status().value()).isEqualTo(429);
        });
        assertThat(limited.getActiveClientCount()).isEqualTo(2);

        first.complete();
        limited.broadcast("workload.changed", Map.of()); // the next broadcast notices that the connection is gone

        assertThat(limited.getActiveClientCount()).isEqualTo(1);
        assertThat(limited.subscribe()).isNotNull();
    }
}
