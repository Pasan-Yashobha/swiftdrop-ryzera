package lk.swiftdrop.dispatch.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.UUID;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;

/** Reads the JSON envelopes (docs/events/envelope.schema.json) of the messages Dispatch consumes. */
final class EventEnvelopes {

    private EventEnvelopes() {
    }

    /**
     * Parses a message body into the envelope object. An envelope that a producer serialised twice (a JSON string that
     * holds the envelope) is unwrapped as well.
     *
     * @throws AmqpRejectAndDontRequeueException when the body is not a JSON object
     */
    static JsonNode read(ObjectMapper mapper, byte[] body) {
        try {
            JsonNode root = mapper.readTree(body);
            if (root != null && root.isTextual()) {
                root = mapper.readTree(root.textValue());
            }
            if (root == null || !root.isObject()) {
                throw new AmqpRejectAndDontRequeueException("The message is not a JSON object");
            }
            return root;
        } catch (IOException e) {
            throw new AmqpRejectAndDontRequeueException("The message is not valid JSON", e);
        }
    }

    /** The {@code data} of an envelope (the legacy {@code payload} alias is accepted); a flat event is its own data. */
    static JsonNode data(JsonNode root) {
        JsonNode data = root.get("data");
        if (data == null || data.isNull()) {
            data = root.get("payload");
        }
        return data != null && data.isObject() ? data : root;
    }

    static UUID requiredUuid(JsonNode node, String field) {
        UUID value = optionalUuid(node, field);
        if (value == null) {
            throw new AmqpRejectAndDontRequeueException("The message has no " + field);
        }
        return value;
    }

    static UUID optionalUuid(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) {
            return null;
        }
        try {
            return UUID.fromString(value.asText());
        } catch (IllegalArgumentException e) {
            throw new AmqpRejectAndDontRequeueException("The message has an invalid " + field);
        }
    }
}
