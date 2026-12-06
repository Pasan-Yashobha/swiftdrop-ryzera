package lk.swiftdrop.assistant.nlu;

import static lk.swiftdrop.assistant.nlu.DeliveryLexicon.containsAny;
import static lk.swiftdrop.assistant.nlu.DeliveryLexicon.isLatin;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads one chat message: what the user wants (the intent) and the details in it (tracking number, weight, cities,
 * delivery type, size, promo code). It knows nothing about the conversation; {@code BuiltInAssistantClient} combines
 * the readings of several messages.
 */
public final class MessageReader {
    public enum Intent { TRACK, WHERE, HISTORY, FEE, FAQ, GREETING, THANKS, CAPABILITIES, FOLLOW_UP, UNKNOWN }

    public enum Role { ORIGIN, DESTINATION, ANY }

    /** A place named in the message; {@code name} is the English city name ("Kandy"). */
    public record Place(String name, Role role) { }

    /**
     * @param aboutDelivery the message names a parcel or a delivery and nothing clearly off topic: when the assistant
     *                      has no answer for it, that is a question for the team rather than something to refuse
     */
    public record Reading(Intent intent, DeliveryLexicon.Faq faq, String trackingNumber, BigDecimal weightKg,
                          BigDecimal bareNumber, List<Place> places, String unknownPlace, String deliveryType,
                          String size, String promoCode, boolean aboutDelivery) { }

    private static final Pattern DEMO_TRACKING = Pattern.compile("(?i)(?<![A-Z0-9])SD[\\s-]?(\\d{4})[\\s-]?(\\d{4})(?![A-Z0-9])");
    private static final Pattern TRACKING = Pattern.compile("(?i)(?<![A-Z0-9-])SD-?[0-9A-Z][0-9A-Z-]{4,29}(?![A-Z0-9-])");
    private static final Pattern KILOS = Pattern.compile(
            "(\\d+(?:\\.\\d+)?)\\s*(kg|kgs|kilo|kilos|kilogram|kilograms|kilogramme|kilogrammes|kilo\\p{L}*|කිලෝ|கிலோ)"
                    + "(?![a-z])");
    private static final Pattern GRAMS = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*(g|gr|gram|grams|grammes|ග්රෑම්|கிராம்)(?![a-z])");
    private static final Pattern BARE_NUMBER = Pattern.compile("^(?:about |around |its |it is )?(\\d+(?:\\.\\d+)?)$");
    private static final Pattern PROMO = Pattern.compile("\\b(?:promo code|promo|coupon code|coupon|voucher|discount code)"
            + "\\s+(?:is\\s+)?([a-z0-9]{3,20})\\b");
    private static final Pattern CANCELLED = Pattern.compile("\\bcancell?ed\\b");
    private static final Pattern SIZE = Pattern.compile("\\b(small|medium|large)\\b");
    private static final Pattern MY_PARCEL = Pattern.compile("\\bmy (parcel|package|order|delivery|shipment)\\b");
    private static final Pattern PLACE_AFTER_MARKER = Pattern.compile("\\b(from|to)\\s+([a-z]{3,})\\b");
    private static final Set<String> NOT_PROMO = Set.of("code", "is", "for", "please", "the", "a");

    /** Alias to English city name, longest alias first so "maha nuwara" wins over "nuwara". */
    private final List<Map.Entry<String, String>> aliases;

    /** @param zoneNames names and codes of the real delivery zones, so a zone added later is also recognised */
    public MessageReader(Collection<String> zoneNames) {
        Map<String, String> map = new LinkedHashMap<>();
        DeliveryLexicon.PLACES.forEach((name, spellings) -> spellings.forEach(spelling ->
                map.put(DeliveryLexicon.normalise(spelling), name)));
        for (String zone : zoneNames) {
            String key = DeliveryLexicon.normalise(zone.replace('_', ' '));
            if (!key.isEmpty()) map.putIfAbsent(key, zone);
        }
        this.aliases = map.entrySet().stream()
                .sorted(Comparator.comparingInt((Map.Entry<String, String> entry) -> entry.getKey().length()).reversed())
                .toList();
    }

    public Reading read(String message) {
        String raw = message == null ? "" : message;
        String text = DeliveryLexicon.normalise(raw);
        String trackingNumber = trackingNumber(raw);
        BigDecimal weight = weight(text);
        Matcher bare = BARE_NUMBER.matcher(text);
        BigDecimal bareNumber = bare.matches() ? new BigDecimal(bare.group(1)) : null;
        List<Place> places = places(text);
        String unknownPlace = unknownPlace(text);
        String deliveryType = deliveryType(text);
        Matcher size = SIZE.matcher(text);
        String sizeClass = size.find() ? size.group(1).toUpperCase(Locale.ROOT) : null;
        String promo = promo(text);
        DeliveryLexicon.Faq faq = faq(text);

        // "Cancel my parcel SD-1234-5678" and "SD-1234-5678 arrived damaged" are for the team or the app, not a request to
        // look the parcel up; "was SD-1234-5678 cancelled?" is a status question, so the past tense is left to tracking.
        boolean cancelling = faq == DeliveryLexicon.Faq.CANCEL && !CANCELLED.matcher(text).find();
        boolean forTheTeam = cancelling || faq == DeliveryLexicon.Faq.CONTACT;
        // "How long does it take to send 2 kg to Kandy?" and "do you deliver to Kandy?" are about the service, not a price.
        boolean serviceQuestion = faq == DeliveryLexicon.Faq.DELIVERY_TIME
                || faq == DeliveryLexicon.Faq.CITIES && weight == null;
        Intent intent;
        if (trackingNumber != null && !forTheTeam) {
            intent = Intent.TRACK;
        } else if (faq != null && (forTheTeam || serviceQuestion
                || weight == null && places.isEmpty() && unknownPlace == null)) {
            intent = Intent.FAQ;
        } else if (containsAny(text, DeliveryLexicon.FEE) || weight != null) {
            intent = Intent.FEE;
        } else if (containsAny(text, DeliveryLexicon.WHERE) && containsAny(text, DeliveryLexicon.PARCEL)
                || containsAny(text, DeliveryLexicon.TRACK)) {
            intent = Intent.WHERE;
        } else if (containsAny(text, DeliveryLexicon.HISTORY)) {
            intent = Intent.HISTORY;
        } else if (!places.isEmpty()) {
            intent = Intent.FEE;
        } else if (MY_PARCEL.matcher(text).find()) {
            intent = Intent.WHERE;
        } else if (deliveryType != null || sizeClass != null || promo != null || bareNumber != null) {
            intent = Intent.FOLLOW_UP;
        } else if (containsAny(text, DeliveryLexicon.CAPABILITIES)) {
            intent = Intent.CAPABILITIES;
        } else if (containsAny(text, DeliveryLexicon.GREETING)) {
            intent = Intent.GREETING;
        } else if (containsAny(text, DeliveryLexicon.THANKS)) {
            intent = Intent.THANKS;
        } else {
            intent = Intent.UNKNOWN;
        }
        boolean aboutDelivery = containsAny(text, DeliveryLexicon.PARCEL_CORE)
                && !DeliveryLexicon.matchesAny(text, DeliveryLexicon.OFF_TOPIC)
                && !DeliveryLexicon.matchesAny(text, DeliveryLexicon.OFF_TOPIC_TASK);
        return new Reading(intent, intent == Intent.FAQ ? faq : null, trackingNumber, weight, bareNumber, places,
                unknownPlace, deliveryType, sizeClass, promo, aboutDelivery);
    }

    /** "sd 1234 5678" and "SD12345678" become "SD-1234-5678"; other numbers (SD260796J07NR) are only upper-cased. */
    static String trackingNumber(String raw) {
        Matcher demo = DEMO_TRACKING.matcher(raw);
        if (demo.find()) return "SD-" + demo.group(1) + "-" + demo.group(2);
        Matcher other = TRACKING.matcher(raw);
        while (other.find()) {
            String candidate = other.group().toUpperCase(Locale.ROOT);
            if (candidate.chars().filter(Character::isDigit).count() >= 4) return candidate;
        }
        return null;
    }

    private static BigDecimal weight(String text) {
        Matcher kilos = KILOS.matcher(text);
        if (kilos.find()) return new BigDecimal(kilos.group(1));
        Matcher grams = GRAMS.matcher(text);
        if (grams.find()) return new BigDecimal(grams.group(1)).movePointLeft(3);
        return null;
    }

    private static String deliveryType(String text) {
        boolean express = containsAny(text, DeliveryLexicon.EXPRESS);
        boolean standard = containsAny(text, DeliveryLexicon.STANDARD);
        if (express == standard) return null;
        return express ? "EXPRESS" : "STANDARD";
    }

    private static String promo(String text) {
        Matcher promo = PROMO.matcher(text);
        while (promo.find()) {
            if (!NOT_PROMO.contains(promo.group(1))) return promo.group(1).toUpperCase(Locale.ROOT);
        }
        return null;
    }

    private static DeliveryLexicon.Faq faq(String text) {
        for (var entry : DeliveryLexicon.FAQ.entrySet()) {
            if (containsAny(text, entry.getValue())) return entry.getKey();
        }
        return null;
    }

    /** Finds the places and works out from the words around them which is the pickup city and which the destination. */
    private List<Place> places(String text) {
        record Mention(int start, int end, String name) { }
        boolean[] used = new boolean[text.length()];
        List<Mention> mentions = new ArrayList<>();
        for (var alias : aliases) {
            String spelling = alias.getKey();
            if (spelling.isEmpty()) continue;
            Matcher matcher = (isLatin(spelling)
                    ? Pattern.compile("(?<![\\p{L}\\p{N}])" + Pattern.quote(spelling) + "(?![\\p{L}\\p{N}])")
                    : Pattern.compile(Pattern.quote(spelling))).matcher(text);
            while (matcher.find()) {
                if (anyUsed(used, matcher.start(), matcher.end())) continue;
                for (int i = matcher.start(); i < matcher.end(); i++) used[i] = true;
                mentions.add(new Mention(matcher.start(), matcher.end(), alias.getValue()));
            }
        }
        mentions.sort(Comparator.comparingInt(Mention::start));
        List<Place> places = new ArrayList<>();
        for (Mention mention : mentions) {
            places.add(new Place(mention.name(), role(text, mention.start(), mention.end())));
        }
        return places;
    }

    private static boolean anyUsed(boolean[] used, int start, int end) {
        for (int i = start; i < end; i++) if (used[i]) return true;
        return false;
    }

    private static Role role(String text, int start, int end) {
        String before = text.substring(0, start).trim();
        for (String marker : DeliveryLexicon.ORIGIN_BEFORE) if (endsWithWord(before, marker)) return Role.ORIGIN;
        for (String marker : DeliveryLexicon.DESTINATION_BEFORE) if (endsWithWord(before, marker)) return Role.DESTINATION;
        int wordEnd = text.indexOf(' ', end);
        String attached = text.substring(end, wordEnd < 0 ? text.length() : wordEnd);
        if (!attached.isEmpty()) {
            for (String suffix : DeliveryLexicon.ORIGIN_SUFFIX) if (attached.contains(suffix)) return Role.ORIGIN;
            for (String suffix : DeliveryLexicon.DESTINATION_SUFFIX) if (attached.endsWith(suffix)) return Role.DESTINATION;
        }
        String after = wordEnd < 0 ? "" : text.substring(wordEnd + 1);
        String next = after.contains(" ") ? after.substring(0, after.indexOf(' ')) : after;
        if (DeliveryLexicon.ORIGIN_AFTER.contains(next)) return Role.ORIGIN;
        if (DeliveryLexicon.DESTINATION_AFTER.contains(next)) return Role.DESTINATION;
        return Role.ANY;
    }

    private static boolean endsWithWord(String text, String phrase) {
        return text.equals(phrase) || text.endsWith(" " + phrase);
    }

    /** An English word after "from" or "to" that is no city SwiftDrop knows ("to Ella"). */
    private String unknownPlace(String text) {
        Matcher matcher = PLACE_AFTER_MARKER.matcher(text);
        while (matcher.find()) {
            String word = matcher.group(2);
            if (DeliveryLexicon.NOT_PLACES.contains(word) || isKnown(word)
                    || containsAny(word, DeliveryLexicon.DELIVERY) || containsAny(word, DeliveryLexicon.EXPRESS)
                    || containsAny(word, DeliveryLexicon.STANDARD) || SIZE.matcher(word).matches()) {
                continue;
            }
            return Character.toUpperCase(word.charAt(0)) + word.substring(1);
        }
        return null;
    }

    private boolean isKnown(String word) {
        return aliases.stream().anyMatch(alias -> alias.getKey().equals(word) || alias.getKey().startsWith(word + " "));
    }
}
