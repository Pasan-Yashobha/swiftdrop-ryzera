package lk.swiftdrop.assistant.llm;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import lk.swiftdrop.assistant.chat.ChatService;
import lk.swiftdrop.assistant.nlu.DeliveryLexicon;
import lk.swiftdrop.assistant.nlu.MessageReader;
import lk.swiftdrop.assistant.nlu.MessageReader.Intent;
import lk.swiftdrop.assistant.nlu.MessageReader.Reading;
import lk.swiftdrop.assistant.tools.SwiftDropTools;

/**
 * The assistant used when no Gemini key is set. It needs no network: it reads the conversation with fixed word lists
 * ({@link DeliveryLexicon}), asks for the MCP tools it needs exactly as a model would, and on the next round turns the
 * tool results into a plain answer ({@link BuiltInReplies}). Earlier messages count, so "and express?" after a price
 * reuses the cities and weight already given. Anything it does not recognise gets {@link #OUT_OF_SCOPE}.
 *
 * <p>It is a rule-based engine, not a trained model: it understands the phrasings in the word lists (English, and
 * common Sinhala, Tamil and Singlish ones) and always answers in English.
 */
public class BuiltInAssistantClient implements LlmClient {
    private final ObjectMapper mapper;
    private final BuiltInReplies replies = new BuiltInReplies();

    public BuiltInAssistantClient(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public LlmReply generate(String systemPrompt, List<LlmMessage> conversation, List<ToolDefinition> tools) {
        int lastUser = -1;
        for (int i = 0; i < conversation.size(); i++) {
            if (conversation.get(i) instanceof LlmMessage.User) lastUser = i;
        }
        if (lastUser < 0) return LlmReply.text(OUT_OF_SCOPE);

        Map<String, JsonNode> results = new HashMap<>();
        for (LlmMessage message : conversation.subList(lastUser + 1, conversation.size())) {
            if (message instanceof LlmMessage.ToolResponse response) {
                response.results().forEach(result -> results.put(result.name(), json(result.content())));
            }
        }
        List<BuiltInReplies.Zone> zones = zones(results.get("list_zones"));
        if (zones.isEmpty()) zones = earlierZones(conversation.subList(0, lastUser));
        List<String> zoneNames = new ArrayList<>();
        zones.forEach(zone -> {
            zoneNames.add(zone.name());
            zoneNames.add(zone.code());
        });
        Dialogue dialogue = replay(conversation, lastUser, new MessageReader(zoneNames));
        return decide(dialogue, results, zones);
    }

    /** What the conversation is about now, built by reading every user message in order. */
    private record Dialogue(Intent intent, DeliveryLexicon.Faq faq, Reading reading, Fee fee) { }

    /** The fee question so far: each message fills in or changes some of it. */
    static final class Fee {
        String origin;
        String destination;
        BigDecimal weight;
        BigDecimal invalidWeight;
        String deliveryType;
        String size;
        String promo;
        String unknownPlace;
        boolean started;

        void merge(Reading reading) {
            unknownPlace = reading.unknownPlace();
            invalidWeight = null;
            boolean gotOrigin = false;
            boolean gotDestination = false;
            List<String> unmarked = new ArrayList<>();
            for (MessageReader.Place place : reading.places()) {
                switch (place.role()) {
                    case ORIGIN -> { origin = place.name(); gotOrigin = true; }
                    case DESTINATION -> { destination = place.name(); gotDestination = true; }
                    case ANY -> unmarked.add(place.name());
                }
            }
            if (!unmarked.isEmpty()) {
                if (gotOrigin && !gotDestination) {
                    destination = unmarked.get(0);
                } else if (gotDestination && !gotOrigin) {
                    origin = unmarked.get(0);
                } else if (!gotOrigin) {
                    if (unmarked.size() >= 2) {
                        origin = unmarked.get(0);
                        destination = unmarked.get(1);
                    } else if (origin == null && (destination != null || started)) {
                        // the answer to "Which city will you send it from?"
                        origin = unmarked.get(0);
                    } else {
                        destination = unmarked.get(0);
                    }
                }
            }
            BigDecimal kilos = reading.weightKg();
            if (kilos == null && reading.bareNumber() != null && weight == null && origin != null && destination != null) {
                kilos = reading.bareNumber();   // the answer to "How heavy is the parcel?"
            }
            if (kilos != null) {
                if (kilos.signum() > 0 && kilos.compareTo(BigDecimal.valueOf(SwiftDropTools.MAX_WEIGHT_KG)) <= 0) {
                    weight = kilos;
                } else {
                    invalidWeight = kilos;
                }
            }
            if (reading.deliveryType() != null) deliveryType = reading.deliveryType();
            if (reading.size() != null) size = reading.size();
            if (reading.promoCode() != null) promo = reading.promoCode();
            started = true;
        }
    }

    private Dialogue replay(List<LlmMessage> conversation, int lastUser, MessageReader reader) {
        Intent topic = null;
        Fee fee = new Fee();
        Intent intent = Intent.UNKNOWN;
        DeliveryLexicon.Faq faq = null;
        Reading reading = null;
        for (int i = 0; i <= lastUser; i++) {
            if (!(conversation.get(i) instanceof LlmMessage.User user) || i < lastUser && refused(conversation, i)) {
                continue;
            }
            reading = reader.read(user.text());
            intent = reading.intent();
            faq = reading.faq();
            if (intent == Intent.FOLLOW_UP) {
                if (topic == Intent.FEE) {
                    intent = Intent.FEE;
                } else if (reading.deliveryType() != null) {
                    intent = Intent.FAQ;
                    faq = DeliveryLexicon.Faq.EXPRESS;
                } else {
                    intent = Intent.UNKNOWN;
                }
            }
            if (intent == Intent.FEE) {
                fee.merge(reading);
            } else {
                fee.unknownPlace = null;
                fee.invalidWeight = null;
            }
            if (intent != Intent.UNKNOWN) topic = intent;
        }
        return new Dialogue(intent, faq, reading, fee);
    }

    /** A message the chat refused is skipped, so its words cannot fill in a later fee question. */
    private static boolean refused(List<LlmMessage> conversation, int index) {
        for (int i = index + 1; i < conversation.size(); i++) {
            if (conversation.get(i) instanceof LlmMessage.User) return false;
            if (conversation.get(i) instanceof LlmMessage.Model model) return ChatService.REFUSAL.equals(model.text());
        }
        return false;
    }

    private LlmReply decide(Dialogue dialogue, Map<String, JsonNode> results, List<BuiltInReplies.Zone> zones) {
        return switch (dialogue.intent()) {
            case TRACK -> {
                String number = dialogue.reading().trackingNumber();
                JsonNode result = results.get("track_parcel");
                yield result == null ? call("track_parcel", Map.of("trackingNumber", number))
                        : LlmReply.text(replies.tracking(result, number));
            }
            case WHERE -> {
                JsonNode result = results.get("get_history");
                yield result == null ? call("get_history", Map.of("limit", 3)) : LlmReply.text(replies.where(result));
            }
            case HISTORY -> {
                JsonNode result = results.get("get_history");
                yield result == null ? call("get_history", Map.of("limit", 5)) : LlmReply.text(replies.history(result));
            }
            case FEE -> fee(dialogue.fee(), results, zones);
            case FAQ -> {
                if (dialogue.faq() != DeliveryLexicon.Faq.CITIES) yield LlmReply.text(replies.faq(dialogue.faq()));
                if (!results.containsKey("list_zones")) yield call("list_zones", Map.of());
                yield LlmReply.text(zones.isEmpty() ? replies.faq(DeliveryLexicon.Faq.CITIES) : replies.cities(zones));
            }
            case GREETING, CAPABILITIES -> LlmReply.text(replies.capabilities());
            case THANKS -> LlmReply.text(replies.thanks());
            // About a parcel or a delivery but not something it knows: the team can answer. Anything else is refused.
            default -> LlmReply.text(dialogue.reading() != null && dialogue.reading().aboutDelivery()
                    ? replies.noAnswer() : OUT_OF_SCOPE);
        };
    }

    private LlmReply fee(Fee fee, Map<String, JsonNode> results, List<BuiltInReplies.Zone> zones) {
        if (fee.invalidWeight != null) return LlmReply.text(replies.weightLimit(fee.invalidWeight));
        if (!results.containsKey("list_zones")) return call("list_zones", Map.of());
        if (zones.isEmpty()) return LlmReply.text(replies.zonesUnavailable());
        if (fee.unknownPlace != null) return LlmReply.text(replies.notServed(fee.unknownPlace, zones));
        BuiltInReplies.Zone origin = fee.origin == null ? null : zone(fee.origin, zones);
        BuiltInReplies.Zone destination = fee.destination == null ? null : zone(fee.destination, zones);
        if (fee.origin != null && origin == null) return LlmReply.text(replies.notServed(fee.origin, zones));
        if (fee.destination != null && destination == null) {
            return LlmReply.text(replies.notServed(fee.destination, zones));
        }
        if (origin == null) return LlmReply.text(replies.askOrigin(zones));
        if (destination == null) return LlmReply.text(replies.askDestination(zones));
        if (fee.weight == null) return LlmReply.text(replies.askWeight());
        JsonNode quote = results.get("estimate_fee");
        if (quote == null) {
            Map<String, Object> arguments = new LinkedHashMap<>();
            arguments.put("originZone", origin.code());
            arguments.put("destinationZone", destination.code());
            arguments.put("weightKg", fee.weight.doubleValue());
            arguments.put("deliveryType", fee.deliveryType == null ? "STANDARD" : fee.deliveryType);
            if (fee.size != null) arguments.put("sizeClass", fee.size);
            if (fee.promo != null) arguments.put("promoCode", fee.promo);
            return call("estimate_fee", arguments);
        }
        return LlmReply.text(replies.fee(quote, fee.weight, fee.size, zones));
    }

    /** The real zone for a city name: same name, same code, or a name that starts with it ("Colombo City"). */
    private static BuiltInReplies.Zone zone(String place, List<BuiltInReplies.Zone> zones) {
        String wanted = place.toLowerCase(Locale.ROOT);
        String code = place.toUpperCase(Locale.ROOT).replace(' ', '_');
        for (BuiltInReplies.Zone zone : zones) {
            if (zone.name().equalsIgnoreCase(place) || zone.code().equals(code)) return zone;
        }
        for (BuiltInReplies.Zone zone : zones) {
            if (zone.name().toLowerCase(Locale.ROOT).startsWith(wanted + " ")) return zone;
        }
        return null;
    }

    private List<BuiltInReplies.Zone> earlierZones(List<LlmMessage> earlier) {
        for (int i = earlier.size() - 1; i >= 0; i--) {
            if (earlier.get(i) instanceof LlmMessage.ToolResponse response) {
                for (ToolResult result : response.results()) {
                    if (result.name().equals("list_zones")) {
                        List<BuiltInReplies.Zone> zones = zones(json(result.content()));
                        if (!zones.isEmpty()) return zones;
                    }
                }
            }
        }
        return List.of();
    }

    private static List<BuiltInReplies.Zone> zones(JsonNode result) {
        List<BuiltInReplies.Zone> zones = new ArrayList<>();
        if (result == null) return zones;
        for (JsonNode zone : result.path("zones")) {
            String code = zone.path("code").asText("");
            if (!code.isBlank()) zones.add(new BuiltInReplies.Zone(code, zone.path("name").asText(code)));
        }
        return zones;
    }

    private JsonNode json(String content) {
        try {
            JsonNode node = mapper.readTree(content);
            return node == null ? mapper.createObjectNode().put("error", "No answer.") : node;
        } catch (Exception exception) {
            return mapper.createObjectNode().put("error", "The answer could not be read.");
        }
    }

    private static LlmReply call(String tool, Map<String, Object> arguments) {
        return new LlmReply("", List.of(new ToolCall(tool, arguments)), null);
    }
}
