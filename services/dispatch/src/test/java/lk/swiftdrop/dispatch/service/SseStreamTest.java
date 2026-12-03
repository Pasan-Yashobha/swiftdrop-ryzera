package lk.swiftdrop.dispatch.service;

import java.util.Map;
import lk.swiftdrop.dispatch.testsupport.TestProperties;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;

/** What an open stream really receives: the named events of the dispatch console and the keep-alive comments. */
class SseStreamTest {

    private final SseEmitterService service = new SseEmitterService(TestProperties.dispatchDefaults());
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new StreamController(service)).build();

    @RestController
    public static class StreamController {
        private final SseEmitterService service;

        public StreamController(SseEmitterService service) {
            this.service = service;
        }

        @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
        public SseEmitter stream() {
            return service.subscribe();
        }
    }

    @Test
    @DisplayName("The stream carries the named console events and a keep-alive comment")
    void streamCarriesEventsAndKeepAlive() throws Exception {
        MvcResult result = mvc.perform(get("/stream").accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(request().asyncStarted())
                .andReturn();

        service.broadcast("assignment.created", Map.of("parcelId", "p1"));
        service.broadcast("assignment.reassigned", Map.of("parcelId", "p2"));
        service.broadcast("workload.changed", Map.of("courierId", "c1"));
        service.heartbeat();

        String stream = result.getResponse().getContentAsString();
        assertThat(stream).contains("event:connected");
        assertThat(stream).contains("event:assignment.created\ndata:{\"parcelId\":\"p1\"}\n\n");
        assertThat(stream).contains("event:assignment.reassigned\ndata:{\"parcelId\":\"p2\"}\n\n");
        assertThat(stream).contains("event:workload.changed\ndata:{\"courierId\":\"c1\"}\n\n");
        assertThat(stream).contains(":keep-alive\n\n");
        assertThat(stream.indexOf(":keep-alive")).isGreaterThan(stream.indexOf("event:workload.changed"));
    }

    @Test
    @DisplayName("Every keep-alive is a single comment line, however often it is sent")
    void keepAliveIsAPlainCommentEachTime() throws Exception {
        MvcResult result = mvc.perform(get("/stream").accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(request().asyncStarted())
                .andReturn();

        service.heartbeat();
        service.heartbeat();
        service.heartbeat();

        String stream = result.getResponse().getContentAsString();
        assertThat(stream.split(":keep-alive\n\n", -1)).hasSize(4);
        assertThat(stream).doesNotContain(":keep-alive\n\n\n");
    }
}
