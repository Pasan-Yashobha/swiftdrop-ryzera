package lk.swiftdrop.assistant.llm;

import java.util.List;

/** Talks to the language model. Implementations: Gemini, the built-in assistant, and scripted fakes in tests. */
public interface LlmClient {
    /** The whole reply a model gives for a message outside SwiftDrop deliveries; the chat swaps it for the refusal. */
    String OUT_OF_SCOPE = "OUT_OF_SCOPE";

    LlmReply generate(String systemPrompt, List<LlmMessage> conversation, List<ToolDefinition> tools);
}
