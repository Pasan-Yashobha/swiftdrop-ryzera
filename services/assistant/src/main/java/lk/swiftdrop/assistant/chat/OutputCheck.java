package lk.swiftdrop.assistant.chat;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import lk.swiftdrop.assistant.llm.LlmClient;

/**
 * The last check before a reply reaches the user. A reply that is the out-of-scope signal, mixes that signal with
 * other text, repeats part of the system prompt, or contains something that looks like a token or key is replaced
 * with a fixed sentence, so a model mistake cannot leak rules or secrets or a half-answer.
 */
final class OutputCheck {
    /** Eight words in a row taken from the system prompt are treated as a leak; ordinary answers never match that. */
    static final int LEAK_WORDS = 8;

    private static final List<Pattern> SECRETS = List.of(
            Pattern.compile("eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}"),                   // a JWT
            Pattern.compile("(?i)\\bbearer\\s+[A-Za-z0-9._~+/=-]{16,}"),                   // an Authorization header
            Pattern.compile("\\bAIza[0-9A-Za-z_-]{30,}"),                                  // a Google API key
            Pattern.compile("\\bsk-[A-Za-z0-9_-]{20,}"),                                   // an OpenAI-style key
            Pattern.compile("(?i)\\b(api[_ -]?key|secret|token|password)\\s*[:=]\\s*\\S{8,}"),
            Pattern.compile("\\b[A-Fa-f0-9]{40,}\\b"));                                   // a long hex secret

    private final Set<String> promptShingles;

    OutputCheck(String systemPrompt) {
        Set<String> shingles = new HashSet<>();
        // Sentence by sentence; the public contact sentence is something the assistant may repeat word for word.
        for (String sentence : systemPrompt.split("(?<=\\.)\\s+|\\n")) {
            if (!sentence.contains("@")) shingles.addAll(shingles(sentence));
        }
        this.promptShingles = shingles;
    }

    /** The reply to show: the model's own, or the refusal, or the safe sentence. */
    String review(String reply) {
        String text = reply.trim();
        String bare = text.replaceAll("[\\s.\"'`*]", "");
        if (bare.equals(LlmClient.OUT_OF_SCOPE) || text.contains(LlmClient.OUT_OF_SCOPE)) {
            return ChatService.REFUSAL;
        }
        for (Pattern secret : SECRETS) {
            if (secret.matcher(text).find()) return ChatService.SAFE_REPLY;
        }
        if (!promptShingles.isEmpty()) {
            for (String shingle : shingles(text)) {
                if (promptShingles.contains(shingle)) return ChatService.REFUSAL;
            }
        }
        // Plain text only: drop markdown bold markers if a model added them anyway.
        return text.replace("**", "");
    }

    private static Set<String> shingles(String text) {
        String[] words = Arrays.stream(text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}_]+"))
                .filter(word -> !word.isEmpty()).toArray(String[]::new);
        Set<String> shingles = new HashSet<>();
        for (int i = 0; i + LEAK_WORDS <= words.length; i++) {
            shingles.add(String.join(" ", Arrays.copyOfRange(words, i, i + LEAK_WORDS)));
        }
        return shingles;
    }
}
