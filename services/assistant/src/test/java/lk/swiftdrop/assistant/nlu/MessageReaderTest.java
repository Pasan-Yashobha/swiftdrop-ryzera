package lk.swiftdrop.assistant.nlu;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import lk.swiftdrop.assistant.nlu.MessageReader.Intent;
import lk.swiftdrop.assistant.nlu.MessageReader.Place;
import lk.swiftdrop.assistant.nlu.MessageReader.Role;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** The word lists at work: intents, tracking numbers, weights and which city is the pickup and which the destination. */
class MessageReaderTest {
    final MessageReader reader = new MessageReader(List.of("Colombo", "COLOMBO", "Kandy", "KANDY", "Galle", "GALLE",
            "Jaffna", "JAFFNA", "Hambantota", "HAMBANTOTA"));

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "Where is my parcel?|WHERE",
            "track my package|WHERE",
            "මගේ පාර්සලය කොහෙද|WHERE",
            "என் பார்சல் எங்கே|WHERE",
            "mage parcel eka koheda|WHERE",
            "track SD-1234-5678|TRACK",
            "SD260796J07NR|TRACK",
            "was SD260796J07NR cancelled?|TRACK",
            "SD260796J07NR arrived damaged|FAQ",
            "how long will delivery take?|FAQ",
            "How does delivery work?|FAQ",
            "what is SwiftDrop?|FAQ",
            "how long to send 2 kg from Colombo to Kandy?|FAQ",
            "whats the cheapest way to send a parcel?|FAQ",
            "do you deliver to Colombo?|FAQ",
            "my parcel is damaged|FAQ",
            "can I change the delivery address?|FAQ",
            "I lost my tracking number|FAQ",
            "how do I create a delivery?|FAQ",
            "cancel my parcel SD-1234-5678|FAQ",
            "can I cancel SD260796J07NR?|FAQ",
            "How much to send 2 kg to Kandy?|FEE",
            "කොළඹ සිට මහනුවරට ගාස්තුව|FEE",
            "கொழும்பிலிருந்து கண்டிக்கு 2 கிலோ அனுப்ப எவ்வளவு|FEE",
            "kandy ta 2kg yawanna keeyada|FEE",
            "Galle|FEE",
            "my recent parcels|HISTORY",
            "show my order history|HISTORY",
            "and express?|FOLLOW_UP",
            "4|FOLLOW_UP",
            "what is the weight limit|FAQ",
            "parcel eka kohomada track karanne|FAQ",
            "පාර්සල් එක ට්‍රැක් කරන්නේ කොහොමද|FAQ",
            "hi|GREETING",
            "what can you do|CAPABILITIES",
            "thank you|THANKS",
            "tell me something|UNKNOWN"})
    void intents(String message, Intent expected) {
        assertThat(reader.read(message).intent()).as(message).isEqualTo(expected);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "track sd 1234 5678|SD-1234-5678",
            "SD12345678 please|SD-1234-5678",
            "where is Sd-4821-0937?|SD-4821-0937",
            "status of sd260796j07nr|SD260796J07NR"})
    void trackingNumbersAreFoundAndTidied(String message, String expected) {
        assertThat(reader.read(message).trackingNumber()).isEqualTo(expected);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "2 kg|2", "2kg|2", "2.5 kilos|2.5", "3 kilograms|3", "500 g|0.500", "750 grams|0.750",
            "2 කිලෝ|2", "2 கிலோ|2"})
    void weights(String message, String kilos) {
        assertThat(reader.read("send " + message + " to Kandy").weightKg()).isEqualByComparingTo(new BigDecimal(kilos));
    }

    @Test
    void pickupAndDestinationComeFromTheWordsAroundTheCityInEachLanguage() {
        assertThat(reader.read("from Colombo to Kandy").places())
                .containsExactly(new Place("Colombo", Role.ORIGIN), new Place("Kandy", Role.DESTINATION));
        assertThat(reader.read("කොළඹ සිට මහනුවරට").places())
                .containsExactly(new Place("Colombo", Role.ORIGIN), new Place("Kandy", Role.DESTINATION));
        assertThat(reader.read("ගාල්ලෙන් යාපනයට").places()).extracting(Place::name).containsExactly("Galle", "Jaffna");
        assertThat(reader.read("கொழும்பிலிருந்து காலிக்கு").places())
                .containsExactly(new Place("Colombo", Role.ORIGIN), new Place("Galle", Role.DESTINATION));
        assertThat(reader.read("kandy ta yawanna").places()).containsExactly(new Place("Kandy", Role.DESTINATION));
        assertThat(reader.read("colombo indan galle ta").places())
                .containsExactly(new Place("Colombo", Role.ORIGIN), new Place("Galle", Role.DESTINATION));
        assertThat(reader.read("Colombo").places()).containsExactly(new Place("Colombo", Role.ANY));
        // the longer name wins: Negombo in Tamil contains the word for Colombo
        assertThat(reader.read("நீர்கொழும்பு").places()).extracting(Place::name).containsExactly("Negombo");
        // a zone the Pricing service added later is found by its own name
        assertThat(reader.read("to Hambantota").places()).extracting(Place::name).containsExactly("Hambantota");
    }

    @Test
    void otherDetails() {
        var reading = reader.read("price for 2kg large express from Colombo to Ella with promo code save10");
        assertThat(reading.size()).isEqualTo("LARGE");
        assertThat(reading.deliveryType()).isEqualTo("EXPRESS");
        assertThat(reading.promoCode()).isEqualTo("SAVE10");
        assertThat(reading.unknownPlace()).isEqualTo("Ella");
        assertThat(reader.read("standard please").deliveryType()).isEqualTo("STANDARD");
        assertThat(reader.read("how much to send it to my mother").unknownPlace()).isNull();
    }

    @Test
    void normalisingDropsJoinersPunctuationAndCase() {
        assertThat(DeliveryLexicon.normalise("Where's   MY parcel?!")).isEqualTo("wheres my parcel");
        assertThat(DeliveryLexicon.normalise("ට්‍රැක්")).isEqualTo("ට්රැක්");
        assertThat(DeliveryLexicon.normalise("2.5kg.")).isEqualTo("2.5kg");
        assertThat(DeliveryLexicon.matches("delivered today", "deliver*")).isTrue();
        assertThat(DeliveryLexicon.matches("redeliver", "deliver*")).isFalse();
        assertThat(DeliveryLexicon.matches("which", "hi")).isFalse();
        assertThat(DeliveryLexicon.matches("මහනුවරට", "මහනුවර")).isTrue();
    }
}
