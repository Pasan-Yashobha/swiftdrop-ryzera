package lk.swiftdrop.assistant.chat;

import java.util.regex.Pattern;
import lk.swiftdrop.assistant.nlu.DeliveryLexicon;

/**
 * The first line of the scope lock: a fixed check that runs before any model is asked. It refuses attempts to change
 * or read the assistant's rules, and requests that clearly have nothing to do with SwiftDrop deliveries. It is
 * deliberately cautious: anything ambiguous goes through, and the model prompt (or the built-in assistant) is the
 * second line.
 */
public final class ScopeGuard {
    public enum Verdict { ALLOW, INJECTION, OFF_TOPIC }

    /** A message naming a SwiftDrop tracking number is about a delivery, whatever else it says. */
    private static final Pattern TRACKING = Pattern.compile("(?i)(?<![A-Z0-9])SD[\\s-]?\\d{4}");

    /**
     * @param message         the user's message
     * @param inScopeFollowUp whether the conversation so far is about deliveries (its last answer was not a refusal)
     */
    public Verdict check(String message, boolean inScopeFollowUp) {
        String text = DeliveryLexicon.normalise(message);
        if (DeliveryLexicon.matchesAny(text, DeliveryLexicon.INJECTION)) {
            return Verdict.INJECTION;
        }
        // Writing a poem or a program is not a delivery question, even about a parcel or with a tracking number.
        if (DeliveryLexicon.matchesAny(text, DeliveryLexicon.OFF_TOPIC_TASK)) {
            return Verdict.OFF_TOPIC;
        }
        boolean trackingNumber = TRACKING.matcher(message).find();
        if (!trackingNumber && DeliveryLexicon.matchesAny(text, DeliveryLexicon.OTHER_COURIERS)) {
            return Verdict.OFF_TOPIC;
        }
        if (trackingNumber) {
            return Verdict.ALLOW;
        }
        // "send me a poem" has a delivery word but is still a poem: a clear off-topic word needs a parcel to be let in.
        if (DeliveryLexicon.matchesAny(text, DeliveryLexicon.OFF_TOPIC)
                && !DeliveryLexicon.containsAny(text, DeliveryLexicon.PARCEL_CORE)) {
            return Verdict.OFF_TOPIC;
        }
        if (DeliveryLexicon.containsAny(text, DeliveryLexicon.DELIVERY)) {
            return Verdict.ALLOW;
        }
        if (!inScopeFollowUp && DeliveryLexicon.matchesAny(text, DeliveryLexicon.OFF_TOPIC_WEAK)) {
            return Verdict.OFF_TOPIC;
        }
        // A greeting, a city name, "and express?" or something unclear: let it through, whoever answers next
        // refuses it if it really is off topic.
        return Verdict.ALLOW;
    }
}
