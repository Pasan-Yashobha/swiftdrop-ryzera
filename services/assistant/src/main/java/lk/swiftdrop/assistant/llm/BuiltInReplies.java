package lk.swiftdrop.assistant.llm;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import lk.swiftdrop.assistant.nlu.DeliveryLexicon;
import lk.swiftdrop.assistant.tools.SampleData;
import lk.swiftdrop.assistant.tools.SwiftDropTools;

/**
 * The built-in assistant's wording. Every fact comes from a tool result or from what SwiftDrop's own pages say
 * (landing page FAQ, customer app, tracking contract). Times are Sri Lanka time, money is {@code LKR 1,240.00},
 * statuses are words, and there are no ids or tool names.
 */
final class BuiltInReplies {
    static final ZoneOffset SRI_LANKA = ZoneOffset.ofHoursMinutes(5, 30);
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH);
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH);
    private static final int MAX_LINES = 4;

    record Zone(String code, String name) { }

    private static final Map<String, String> STATUS = Map.ofEntries(
            Map.entry("CREATED", "booked"), Map.entry("ASSIGNED", "booked, with a rider assigned"),
            Map.entry("PICKED_UP", "picked up"), Map.entry("IN_TRANSIT", "on its way between cities"),
            Map.entry("OUT_FOR_DELIVERY", "out for delivery"), Map.entry("DELIVERED", "delivered"),
            Map.entry("FAILED", "not delivered yet, after a failed attempt"), Map.entry("RESCHEDULED", "rescheduled"),
            Map.entry("RETURNED", "returned to the sender"), Map.entry("CANCELLED", "cancelled"));

    private static final Map<String, String> FAILURE = Map.of(
            "NOT_HOME", "nobody was available to receive it", "ADDRESS_NOT_FOUND", "the address could not be found",
            "REFUSED", "it was refused", "DAMAGED", "it was damaged", "ACCESS_RESTRICTED", "the address could not be reached",
            "WEATHER", "of the weather");

    // ---------------------------------------------------------------- fixed answers

    String capabilities() {
        return "Hello, I'm the SwiftDrop delivery assistant. I can track a parcel from its tracking number, tell you "
                + "what sending a parcel costs between our cities, show your recent parcels, and answer questions about "
                + "how SwiftDrop works. I can't help with other topics. What would you like to do?";
    }

    String thanks() {
        return "You're welcome. Is there anything else about your deliveries I can help with?";
    }

    String faq(DeliveryLexicon.Faq faq) {
        return switch (faq) {
            case WEIGHT_LIMIT -> "Each parcel can weigh up to " + SwiftDropTools.MAX_WEIGHT_KG + " kg. There are "
                    + "three sizes, small, medium and large, and a larger size adds a little to the price.";
            case EXPRESS -> "Standard is the usual service. Express is the faster one and costs more: each route has "
                    + "its own express surcharge. Tell me the two cities and the weight and I can price either.";
            case BOOKING -> "Sign in to the SwiftDrop customer app and choose Book a delivery. Enter both addresses, "
                    + "the parcel size and weight, check the price and confirm. A rider then collects the parcel from "
                    + "the pickup address.";
            case TRACKING_PAGE -> "Send me the tracking number and I'll look it up, or enter it on the SwiftDrop "
                    + "tracking page; no account is needed. The number starts with SD and is in your booking email and "
                    + "in My deliveries. The page shows the current status, each step so far and, while the parcel is "
                    + "on its way, the expected delivery time.";
            case CONTACT -> "You can email hello@swiftdrop.lk, every day from 8 am to 8 pm. Add the tracking number "
                    + "so the team can find the parcel straight away.";
            case PRICING -> "Every route between our cities has its own rate: a base fare, a charge per kilogram and "
                    + "a surcharge for the parcel size. Express adds a surcharge for that route, and a promo code takes "
                    + "money off. Tell me the cities and the weight and I'll work it out.";
            case CANCEL -> "You can cancel a booking until the rider picks the parcel up, and also while a delivery is "
                    + "rescheduled. Open the delivery in My deliveries and choose Cancel booking. Once a parcel is on "
                    + "its way it can no longer be cancelled.";
            case CITIES -> "SwiftDrop picks up and delivers between its cities. Tell me where you are sending from and "
                    + "to, and I'll check the route.";
            case DELIVERY_TIME -> "How long a delivery takes depends on the route and on whether you choose standard or "
                    + "express, which is faster. Once a parcel is booked, tracking shows its expected delivery window: "
                    + "send me the tracking number, or ask me where your parcel is.";
            case CHEAPEST -> "Standard delivery is the cheaper choice; express costs more. Tell me the two cities and "
                    + "the weight and I'll work out the fee for either.";
            case OVERVIEW -> "You book a delivery with two addresses and the parcel's size and weight, and you see the "
                    + "price before you confirm. A rider collects the parcel, and you can follow every step with its "
                    + "tracking number (it starts with SD). Standard is the usual service, express is faster, and a "
                    + "parcel can weigh up to " + SwiftDropTools.MAX_WEIGHT_KG + " kg. Customers book in the customer "
                    + "app, merchants on the Orders page of the merchant portal.";
        };
    }

    /** A question about parcels or deliveries that none of the fixed answers covers: the team can answer it. */
    String noAnswer() {
        return "I don't have that detail. The SwiftDrop team can help: email hello@swiftdrop.lk, every day from 8 am "
                + "to 8 pm. I can track a parcel, work out a delivery fee or show your recent parcels.";
    }

    // ---------------------------------------------------------------- fees

    String cities(List<Zone> zones) {
        return "SwiftDrop picks up and delivers in " + names(zones) + ". Tell me the two cities and the weight and "
                + "I'll work out the fee.";
    }

    String askOrigin(List<Zone> zones) {
        return "Which city will you send it from? SwiftDrop picks up in " + names(zones) + ".";
    }

    String askDestination(List<Zone> zones) {
        return "Which city should it go to? SwiftDrop delivers to " + names(zones) + ".";
    }

    String askWeight() {
        return "How heavy is the parcel? Tell me the weight in kg, up to " + SwiftDropTools.MAX_WEIGHT_KG + " kg.";
    }

    String weightLimit(BigDecimal weight) {
        if (weight.signum() <= 0) {
            return "Please tell me the parcel's weight in kg: more than 0 and up to " + SwiftDropTools.MAX_WEIGHT_KG + " kg.";
        }
        return "SwiftDrop takes parcels of up to " + SwiftDropTools.MAX_WEIGHT_KG + " kg each, so I can't price "
                + kilos(weight) + " as one parcel. If you split it into parcels of " + SwiftDropTools.MAX_WEIGHT_KG
                + " kg or less, tell me the weight of each and I'll work out the fee.";
    }

    String notServed(String place, List<Zone> zones) {
        return "SwiftDrop does not deliver to " + place + " yet. We pick up and deliver in " + names(zones) + ".";
    }

    String zonesUnavailable() {
        return "I can't load the delivery areas right now, so I can't work out a fee. Please try again in a few minutes.";
    }

    String fee(JsonNode result, BigDecimal weight, String size, List<Zone> zones) {
        if (result.has("error")) {
            String error = result.path("error").asText();
            int hint = error.indexOf(" The delivery zones are");
            String reason = hint < 0 ? error : error.substring(0, hint);
            return reason.contains("zone") || reason.contains("No price") ? reason + " SwiftDrop delivers in "
                    + names(zones) + "." : reason;
        }
        String type = "EXPRESS".equals(result.path("deliveryType").asText()) ? "express" : "standard";
        StringBuilder text = new StringBuilder("Sending ").append(kilos(weight));
        if (size != null) text.append(" (").append(size.toLowerCase(Locale.ROOT)).append(" size)");
        text.append(" from ").append(zoneName(result.path("from").asText(), zones))
                .append(" to ").append(zoneName(result.path("to").asText(), zones))
                .append(" costs ").append(money(result.path("currency").asText("LKR"), result.path("total").decimalValue()))
                .append(" with ").append(type).append(" delivery.");
        BigDecimal discount = result.path("breakdown").path("promoDiscount").decimalValue();
        if (result.hasNonNull("promoCode")) {
            text.append(discount.signum() > 0
                    ? " That includes " + money(result.path("currency").asText("LKR"), discount) + " off with "
                            + result.path("promoCode").asText() + "."
                    : " The promo code " + result.path("promoCode").asText() + " did not change the price.");
        }
        if ("standard".equals(type)) text.append(" Would you like the express price too?");
        return text.toString();
    }

    // ---------------------------------------------------------------- parcels

    String tracking(JsonNode result, String number) {
        if (result.has("error")) {
            return result.path("error").asText();
        }
        if (result.path("demo").asBoolean(false)) {
            return SampleData.NOTE + " " + sampleTracking(result, number);
        }
        JsonNode data = result.path("data");
        if (!data.isObject()) {
            return "I found parcel " + number + " but could not read its details. Please open it on the SwiftDrop "
                    + "tracking page.";
        }
        String shown = data.path("trackingNo").asText(number);
        StringBuilder text = new StringBuilder("Parcel ").append(shown);
        String from = data.path("origin").path("city").asText("");
        String to = data.path("destination").path("city").asText("");
        if (!from.isBlank() && !to.isBlank()) text.append(" (").append(from).append(" to ").append(to).append(")");
        String status = data.path("status").asText("");
        String delivered = when(data.path("deliveredAt").asText(null));
        if ("DELIVERED".equals(status) && delivered != null) {
            return text.append(" was delivered on ").append(delivered).append(".").toString();
        }
        text.append(" is ").append(status(status)).append(".");
        JsonNode latest = latest(data.path("history"));
        if (latest != null) {
            String at = when(latest.path("at").asText(null));
            String where = latest.path("location").asText("");
            if (at != null) {
                text.append(" Last update: ").append(where.isBlank() ? "" : where + ", ").append(at).append(".");
            }
        }
        String failure = data.path("failure").path("code").asText("");
        if (!failure.isBlank()) {
            text.append(" The attempt did not succeed because ")
                    .append(FAILURE.getOrDefault(failure, "of a problem at the address")).append(".");
        }
        String window = window(data.path("eta").path("from").asText(null), data.path("eta").path("to").asText(null));
        if (window != null) text.append(" Expected delivery: ").append(window).append(".");
        return text.toString();
    }

    private String sampleTracking(JsonNode result, String number) {
        StringBuilder text = new StringBuilder("Parcel ").append(result.path("trackingNumber").asText(number))
                .append(" is ").append(status(result.path("status").asText(""))).append(".");
        JsonNode latest = latest(result.path("events"));
        if (latest != null && when(latest.path("at").asText(null)) != null) {
            text.append(" Last update: ").append(latest.path("description").asText("").toLowerCase(Locale.ROOT))
                    .append(", ").append(when(latest.path("at").asText(null))).append(".");
        }
        return text.toString();
    }

    /** "Where is my parcel" without a number: the newest parcel, and how to ask about another. */
    String where(JsonNode result) {
        if (result.has("error")) {
            String error = result.path("error").asText();
            if (error.contains("customer accounts")) {
                return "Please send me the tracking number (it starts with SD) and I'll look it up. Your shop's "
                        + "parcels are also listed on the Orders page of the merchant portal.";
            }
            return "I can't load your parcels right now. If you have the tracking number, send it to me and I'll "
                    + "look it up.";
        }
        List<JsonNode> parcels = parcels(result);
        if (parcels.isEmpty()) {
            return "I can't find any parcels on your account yet. If you have a tracking number, send it to me and "
                    + "I'll look it up.";
        }
        JsonNode newest = parcels.get(0);
        StringBuilder text = new StringBuilder(demoPrefix(result)).append("Your latest parcel, ")
                .append(describe(newest)).append(", is ").append(status(newest.path("status").asText(""))).append(".");
        String booked = when(newest.path("bookedAt").asText(newest.path("createdAt").asText(null)));
        if (booked != null) text.append(" It was booked on ").append(booked).append(".");
        if (parcels.size() > 1) {
            List<String> others = parcels.subList(1, parcels.size()).stream()
                    .map(parcel -> parcel.path("trackingNumber").asText()).toList();
            text.append(" You also have ").append(join(others))
                    .append(". To check one of them, send me its tracking number.");
        } else {
            text.append(" To check another parcel, send me its tracking number.");
        }
        return text.toString();
    }

    String history(JsonNode result) {
        if (result.has("error")) {
            return result.path("error").asText();
        }
        List<JsonNode> parcels = parcels(result);
        if (parcels.isEmpty()) {
            return "You have no parcels yet. When you book one in the customer app it will show here and in My deliveries.";
        }
        List<String> lines = new ArrayList<>();
        for (JsonNode parcel : parcels.subList(0, Math.min(MAX_LINES, parcels.size()))) {
            String booked = when(parcel.path("bookedAt").asText(parcel.path("createdAt").asText(null)));
            lines.add(describe(parcel) + ": " + status(parcel.path("status").asText(""))
                    + (booked == null ? "" : ", booked " + booked));
        }
        StringBuilder text = new StringBuilder(demoPrefix(result)).append("Your recent parcels, newest first:\n")
                .append(String.join("\n", lines));
        long total = result.path("totalParcels").asLong(parcels.size());
        if (total > lines.size()) {
            text.append("\nYou have ").append(total).append(" parcels in all; My deliveries lists every one.");
        }
        return text.toString();
    }

    // ---------------------------------------------------------------- helpers

    private static List<JsonNode> parcels(JsonNode result) {
        List<JsonNode> parcels = new ArrayList<>();
        JsonNode list = result.has("parcels") ? result.path("parcels") : result.path("data").path("parcels");
        list.forEach(parcels::add);
        return parcels;
    }

    private static String describe(JsonNode parcel) {
        String number = parcel.path("trackingNumber").asText();
        String from = parcel.path("from").asText("");
        String to = parcel.path("to").asText("");
        return from.isBlank() || to.isBlank() ? number : number + " (" + from + " to " + to + ")";
    }

    private static String demoPrefix(JsonNode result) {
        return result.path("demo").asBoolean(false) ? SampleData.NOTE + " " : "";
    }

    /** The entry with the latest {@code at} time. */
    private static JsonNode latest(JsonNode entries) {
        JsonNode latest = null;
        Instant latestAt = null;
        for (JsonNode entry : entries) {
            Instant at = instant(entry.path("at").asText(null));
            if (at != null && (latestAt == null || at.isAfter(latestAt))) {
                latest = entry;
                latestAt = at;
            }
        }
        return latest;
    }

    static String status(String status) {
        return STATUS.getOrDefault(status, status.toLowerCase(Locale.ROOT).replace('_', ' '));
    }

    /** "13 Nov at 2:20 pm", Sri Lanka time, or null when the value is missing or not a time. */
    static String when(String iso) {
        Instant instant = instant(iso);
        if (instant == null) return null;
        ZonedDateTime local = instant.atZone(SRI_LANKA);
        return DAY.format(local) + " at " + time(local);
    }

    private static String window(String fromIso, String toIso) {
        Instant from = instant(fromIso);
        Instant to = instant(toIso);
        if (from == null || to == null) return null;
        ZonedDateTime start = from.atZone(SRI_LANKA);
        ZonedDateTime end = to.atZone(SRI_LANKA);
        if (start.toLocalDate().equals(end.toLocalDate())) {
            return DAY.format(start) + " between " + time(start) + " and " + time(end);
        }
        return "between " + when(fromIso) + " and " + when(toIso);
    }

    private static String time(ZonedDateTime value) {
        return TIME.format(value).replace("AM", "am").replace("PM", "pm");
    }

    private static Instant instant(String iso) {
        if (iso == null || iso.isBlank()) return null;
        try {
            return Instant.parse(iso);
        } catch (DateTimeParseException exception) {
            return null;
        }
    }

    static String money(String currency, BigDecimal amount) {
        DecimalFormat format = new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.ENGLISH));
        return (currency == null || currency.isBlank() ? "LKR" : currency) + " " + format.format(amount);
    }

    static String kilos(BigDecimal weight) {
        return weight.stripTrailingZeros().toPlainString() + " kg";
    }

    static String names(List<Zone> zones) {
        return join(zones.stream().map(Zone::name).sorted().toList());
    }

    private static String zoneName(String code, List<Zone> zones) {
        return zones.stream().filter(zone -> zone.code().equalsIgnoreCase(code)).map(Zone::name).findFirst()
                .orElse(code.isEmpty() ? code : code.charAt(0) + code.substring(1).toLowerCase(Locale.ROOT));
    }

    static String join(List<String> items) {
        if (items.isEmpty()) return "";
        if (items.size() == 1) return items.get(0);
        return String.join(", ", items.subList(0, items.size() - 1)) + " and " + items.get(items.size() - 1);
    }
}
