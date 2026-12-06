package lk.swiftdrop.assistant.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import lk.swiftdrop.assistant.llm.BuiltInAssistantClient;
import lk.swiftdrop.assistant.llm.GeminiClient;
import lk.swiftdrop.assistant.llm.LlmClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Picks who answers: Gemini when a key and a model name are set, otherwise the built-in assistant, which needs no
 * network. Both use the same MCP tools. To use another model, add an {@link LlmClient} implementation here.
 */
@Configuration
public class LlmConfig {
    private static final Logger log = LoggerFactory.getLogger(LlmConfig.class);

    @Bean
    LlmClient llmClient(AssistantProperties properties, ObjectMapper mapper) {
        if (properties.gemini().configured()) {
            log.info("Using Gemini model {}", properties.gemini().model());
            return new GeminiClient(properties.gemini(), mapper);
        }
        log.info("No Gemini API key or model set (GEMINI_API_KEY, GEMINI_MODEL): using the built-in assistant");
        return new BuiltInAssistantClient(mapper);
    }
}
