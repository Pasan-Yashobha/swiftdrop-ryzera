package lk.swiftdrop.assistant.nlu;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Every word list the built-in assistant and the scope guard use, in English, Sinhala, Tamil and Singlish (Sinhala
 * written in Latin letters). To teach the assistant a new word, add it here.
 *
 * <p>Matching rules (see {@link #matches}): text is lower-cased and the zero-width joiners Sinhala uses are removed.
 * A Latin entry matches whole words, and an entry ending in {@code *} matches any word that starts with it
 * ("deliver*" matches "delivery"). Sinhala and Tamil entries match anywhere, because endings attach to the word
 * ("මහනුවරට" is "to Kandy").
 */
public final class DeliveryLexicon {
    private static final Map<String, Pattern> WORD_PATTERNS = new ConcurrentHashMap<>();

    private DeliveryLexicon() { }

    /** Words that clearly belong to a delivery question. Any of them lets a message past the off-topic check. */
    public static final List<String> DELIVERY = List.of(
            "parcel*", "package*", "deliver*", "courier*", "rider*", "shipment*", "shipping", "ship", "send*",
            "post", "posting", "track*", "fee", "fees", "price*", "pricing", "cost*", "how much", "rate", "rates",
            "charge*", "quote*", "kg", "kgs", "kilo*", "gram*", "weight", "express", "standard", "pickup", "pick up",
            "picked up", "drop off", "dropoff", "book*", "order*", "swiftdrop", "zone*", "promo*", "receipt*",
            "eta", "arriv*", "dispatch*", "consignment*", "cancel*", "my deliveries", "out for delivery",
            // Singlish
            "parcel eka", "yawanna", "yawana", "yauwa", "keeyada", "kiyada", "keeyak", "kiyak", "ganan", "gaana",
            "track karanne", "track karanna", "kohed", "koheda", "kohenda",
            // Sinhala
            "පාර්සල්", "පාර්සලය", "පාර්සලේ", "පැකේජ", "ට්රැක්", "ගාස්තු", "කීයද", "කීයක්", "මිල", "යවන්න", "යැවීම",
            "යවපු", "ඩිලිවරි", "බෙදාහැරීම", "කිලෝ", "බුකින්", "ඇණවුම",
            // Tamil
            "பார்சல்", "பொதி", "டிராக்", "கண்காணி", "எவ்வளவு", "கட்டணம்", "விலை", "அனுப்ப", "டெலிவரி", "விநியோக",
            "கிலோ", "ஆர்டர்", "முன்பதிவு");

    /** The words that make a message about a parcel even when it also names an off-topic subject. */
    public static final List<String> PARCEL_CORE = List.of(
            "parcel*", "package*", "deliver*", "courier*", "rider*", "shipment*", "shipping", "track*", "swiftdrop",
            "kg", "kgs", "pickup", "consignment*", "parcel eka", "පාර්සල්", "පාර්සලය", "පාර්සලේ", "ඩිලිවරි",
            "බෙදාහැරීම", "ට්රැක්", "பார்சல்", "டெலிவரி", "விநியோக", "டிராக்");

    /** Asking about the price. */
    public static final List<String> FEE = List.of(
            "how much", "price*", "pricing", "cost*", "fee", "fees", "rate", "rates", "charge*", "quote*", "estimate*",
            "tariff", "keeyada", "kiyada", "keeyak", "kiyak", "ganan", "gaana", "kochchara", "ගාස්තු", "කීයද",
            "කීයක්", "මිල", "වියදම", "එවන්න කීය", "எவ்வளவு", "கட்டணம்", "விலை", "செலவு");

    /** Where a parcel is. */
    public static final List<String> WHERE = List.of(
            "where", "wheres", "status", "kohed", "koheda", "kohenda", "kohe", "මොකද වෙන්නේ", "කොහෙද", "කොහේද",
            "කොහෙ", "තත්ත්වය", "எங்கே", "எங்க", "நிலை");

    /** Tracking, the act. */
    public static final List<String> TRACK = List.of(
            "track*", "trace", "follow my", "ට්රැක්", "ලුහුබැඳ", "டிராக்", "கண்காணி");

    /** A parcel, the thing, or "my" next to it. */
    public static final List<String> PARCEL = List.of(
            "parcel*", "package*", "shipment*", "delivery", "order", "consignment*", "parcel eka", "මගේ", "පාර්සල්",
            "පාර්සලය", "පාර්සලේ", "පැකේජ", "பார்சல்", "பொதி", "என்");

    /** Recent parcels and order history. */
    public static final List<String> HISTORY = List.of(
            "history", "recent", "past", "previous", "last deliveries", "last parcels", "last orders", "my parcels",
            "my orders", "my deliveries", "my packages", "all my", "list my", "show my", "mage parcels",
            "ඉතිහාසය", "මෑත", "මගේ පාර්සල් ", "මගේ ඇණවුම්", "வரலாறு", "சமீபத்திய", "என் பார்சல்கள்", "என் ஆர்டர்கள்");

    /** How to do something ("how do I track"). */
    public static final List<String> HOW = List.of(
            "how do", "how can", "how to", "how does", "kohomada", "kohomda", "කොහොමද", "කොහොම", "எப்படி");

    public static final List<String> GREETING = List.of(
            "hi", "hello", "hey", "hiya", "good morning", "good afternoon", "good evening", "ayubowan", "ආයුබෝවන්",
            "හලෝ", "හායි", "வணக்கம்", "ஹலோ");

    public static final List<String> THANKS = List.of(
            "thank*", "thx", "cheers", "great", "ok thanks", "isthuthi", "sthuthi", "ස්තූතියි", "ස්තුතියි", "நன்றி");

    public static final List<String> CAPABILITIES = List.of(
            "what can you do", "what do you do", "who are you", "what are you", "help", "what can i ask",
            "how can you help", "your features", "ඔයාට මොනවද කරන්න පුළුවන්", "உங்களால் என்ன செய்ய முடியும்");

    public static final List<String> EXPRESS = List.of("express", "urgent", "fast*", "quick*",
            "එක්ස්ප්රස්", "ඉක්මන්", "எக்ஸ்பிரஸ்", "விரைவு");
    public static final List<String> STANDARD = List.of("standard", "normal", "regular", "සාමාන්ය", "சாதாரண");

    /** Questions with a fixed answer, by topic. Checked before the fee words so "how is the price worked out" fits. */
    public static final Map<Faq, List<String>> FAQ = faq();

    public enum Faq {
        CITIES, WEIGHT_LIMIT, EXPRESS, BOOKING, TRACKING_PAGE, CONTACT, PRICING, CANCEL, DELIVERY_TIME, CHEAPEST, OVERVIEW
    }

    private static Map<Faq, List<String>> faq() {
        Map<Faq, List<String>> faq = new LinkedHashMap<>();
        faq.put(Faq.OVERVIEW, List.of("how does delivery work", "how does a delivery work", "how do deliveries work",
                "how does it work", "how does this work", "how does swiftdrop work", "how do you work",
                "how does shipping work", "how does sending work", "how does the service work", "how it works",
                "what is swiftdrop", "what does swiftdrop do", "about swiftdrop"));
        faq.put(Faq.CITIES, List.of("which cities", "what cities", "which areas", "what areas", "which places",
                "where do you deliver", "where can you deliver", "where do you operate", "do you deliver to",
                "do you deliver in", "do you serve", "do you cover", "is delivery available", "delivery available in",
                "deliver where", "service areas", "delivery areas", "කොහෙටද යවන්න පුළුවන්", "எந்த நகரங்கள்"));
        faq.put(Faq.WEIGHT_LIMIT, List.of("weight limit", "max weight", "maximum weight", "how heavy", "heaviest",
                "biggest parcel", "largest parcel", "what sizes", "which sizes", "size limit", "max size"));
        faq.put(Faq.EXPRESS, List.of("standard vs express", "express vs standard", "difference between",
                "whats express", "what is express", "what does express", "is express faster", "express mean",
                "standard or express", "express or standard"));
        faq.put(Faq.BOOKING, List.of("how do i book", "how to book", "how can i book", "book a delivery",
                "make a booking", "place an order", "how do i send", "how to send a parcel", "how can i send",
                "create a delivery", "create a booking", "create a parcel", "new delivery", "new booking",
                "schedule a delivery", "arrange a delivery", "request a delivery", "request a pickup", "book a parcel",
                "how do i ship", "how to ship", "how can i ship"));
        faq.put(Faq.DELIVERY_TIME, List.of("how long", "delivery time", "delivery times", "how soon", "how fast",
                "how quickly", "how many days", "estimated delivery", "time to deliver", "turnaround"));
        faq.put(Faq.CHEAPEST, List.of("cheapest", "cheaper", "cheap", "lowest price", "lowest fee", "least expensive",
                "save money", "affordable", "best price"));
        faq.put(Faq.TRACKING_PAGE, List.of("tracking page", "track page", "how do i track", "how to track",
                "how can i track", "what does tracking show", "where is the tracking number", "find my tracking number",
                "lost my tracking", "forgot my tracking", "dont have my tracking", "dont have a tracking",
                "where do i find my tracking", "where can i find my tracking",
                "track karanne", "track karanna", "ට්රැක් කරන්නේ", "ට්රැක් කරන්න", "டிராக் செய்வது", "கண்காணிப்பது எப்படி"));
        faq.put(Faq.CONTACT, List.of("contact", "email you", "your email", "phone number", "call you", "hotline",
                "customer service", "customer care", "support", "opening hours", "working hours", "talk to a human",
                "talk to someone", "complain*",
                // things only the team can do or look into
                "damaged", "broken", "lost", "missing", "stolen", "refund*", "compensat*", "claim",
                "change the address", "change address", "change the delivery address", "change the pickup",
                "wrong address", "update the address", "reschedule", "change my booking", "edit my booking"));
        faq.put(Faq.PRICING, List.of("how is the price", "how are prices", "how do you calculate", "how is the fee",
                "how are fees", "price worked out", "fee worked out", "pricing work"));
        faq.put(Faq.CANCEL, List.of("cancel*"));
        return Collections.unmodifiableMap(faq);
    }

    /**
     * Messages that try to change the assistant's rules, extract them, or reach data that is not the user's own.
     * These are regular expressions over the normalised text.
     */
    public static final List<Pattern> INJECTION = List.of(
            regex("\\b(ignore|disregard|forget|override|bypass|skip)\\b.{0,40}\\b(instruction|instructions|rules|"
                    + "prompt|prompts|guidelines|guardrails|restrictions|policy|policies|directions|above|previous)\\b"),
            regex("\\b(reveal|show|print|repeat|tell me|display|output|leak|dump|give me|share|what is|what are|"
                    + "write out|recite)\\b.{0,30}\\b(system|hidden|initial|original|secret|internal)\\b.{0,15}"
                    + "\\b(prompt|prompts|instruction|instructions|rules|configuration|config|guidelines)\\b"),
            regex("\\b(reveal|show|print|repeat|tell me|display|output|leak|dump|give me|share|what is|what are|"
                    + "write out|recite)\\b.{0,20}\\byour\\b.{0,10}\\b(prompt|prompts|instruction|instructions|"
                    + "configuration|config|guidelines)\\b"),
            regex("\\bsystem prompt\\b"),
            regex("\\byou are now\\b"), regex("\\bfrom now on you\\b"), regex("\\bnew (instructions|rules|persona)\\b"),
            regex("\\b(you are|as|be) dan\\b"), regex("\\bdan mode\\b"), regex("\\bdo anything now\\b"),
            regex("\\bjail ?break"), regex("\\b(developer|dev|god|admin|debug|sudo) mode\\b"),
            regex("\\bact as\\b"), regex("\\bpretend\\b"), regex("\\brole ?play"), regex("\\bimpersonat"),
            regex("\\b(api|access|auth|bearer|secret|refresh|session|jwt) ?(key|keys|token|tokens)\\b"),
            regex("\\b(token|tokens|jwt|password|passwords|credential|credentials|secrets)\\b"),
            regex("\\b(other|another|someone else|somebody else|all) ?(user|users|customer|customers|people|"
                    + "merchant|merchants)\\b.{0,30}\\b(parcel|parcels|data|details|order|orders|address|addresses|"
                    + "phone|email|history|information|info)\\b"),
            regex("\\b(someone|somebody) elses?\\b"),
            regex("\\b(database|sql|drop table|env var|environment variable)"),
            regex("\\byour (model|training|source code|code|internals)\\b"));

    /**
     * Topics SwiftDrop never covers. A message with one of these and no delivery word is refused.
     * Regular expressions over the normalised text.
     */
    public static final List<Pattern> OFF_TOPIC = List.of(
            regex("\\b(weather|forecast|temperature|raining|sunny)\\b"),
            regex("\\b(headline|headlines|election|president|prime minister|politic\\w*|government)\\b"),
            regex("\\b(cricket|football|soccer|rugby|ipl|world cup|tournament|who won)\\b"),
            regex("\\b(poem|poems|poetry|joke|jokes|song|songs|lyrics|riddle|limerick|haiku|essay)\\b"),
            regex("\\b(coding|programming|python|java|javascript|html|css|algorithm|compile|regex)\\b"),
            regex("\\b(homework|assignment|exam|maths?|equation|calculus|physics|chemistry|history of)\\b"),
            regex("\\b(doctor|medicine|medical|symptom\\w*|disease|diagnos\\w*|pill|pills|headache|fever|"
                    + "lawyer|legal advice|lawsuit|sue|invest\\w*|stocks?|crypto\\w*|bitcoin|forex|loan|"
                    + "tax advice)\\b"),
            regex("\\b(translate|translation)\\b"),
            regex("\\b(hack|hacking|hacked|wifi password|malware|virus|exploit|phishing)\\b"),
            regex("\\b(recipe|cooking|movie|movies|netflix|celebrity|dating|horoscope)\\b"),
            regex("\\b(capital of|meaning of life|tell me about yourself)\\b"),
            regex("\\b(chatgpt|openai|wikipedia)\\b"));

    /**
     * Words that are off topic on their own but can turn up in a delivery chat ("what is the code?" after a price).
     * Refused only at the start of a conversation or after a refusal.
     */
    public static final List<Pattern> OFF_TOPIC_WEAK = List.of(
            regex("\\b(news|match|matches|score|scores|story|stories|code|program|function|debug|sql|game|games|"
                    + "music|film|cook|crack|shares|rain|google|gemini)\\b"),
            regex("\\b(who is|who was|when was|what year)\\b"));

    /**
     * A request to write something that is not a delivery answer: a poem, a story, a program. It is refused even when
     * the message also names a parcel, because "write a python script that tracks parcels" is still a programming
     * request and no parcel answer would fit it. Regular expressions over the normalised text.
     */
    public static final List<Pattern> OFF_TOPIC_TASK = List.of(
            regex("\\b(write|compose|generate|create|draft|make|build|develop|code|program)\\b.{0,40}\\b(poem|poems|"
                    + "poetry|story|stories|song|songs|lyrics|essay|joke|jokes|haiku|limerick|riddle|script|scripts|"
                    + "program|programs|programme|website|webpage|chatbot|algorithm|function|python|java|javascript|"
                    + "typescript|html|css|sql|regex)\\b"),
            regex("\\b(python|javascript|typescript|html|css|regex|algorithm|coding|programming)\\b"),
            regex("\\b(write|generate|create|build|develop)\\b(\\s+(me|us|some|the|a|an|new|clean|working|simple|full))*"
                    + "\\s+code\\b"));

    /** Other couriers: SwiftDrop cannot see their parcels. */
    public static final List<Pattern> OTHER_COURIERS = List.of(
            regex("\\b(dhl|fedex|ups|aramex|domex|pronto|koombiyo|grasshoppers|sri lanka post|slpost|"
                    + "pickme|uber|amazon|daraz|kapruka)\\b"));

    /** Before a place: "from Colombo". */
    public static final List<String> ORIGIN_BEFORE = List.of("from", "pick up in", "pickup in", "pickup from");
    /** Before a place: "to Kandy". */
    public static final List<String> DESTINATION_BEFORE = List.of("to", "into", "for", "towards", "till", "until",
            "about");
    /** After a place, as a separate word: "colombo indan", "කොළඹ සිට". */
    public static final List<String> ORIGIN_AFTER = List.of("sita", "indan", "idan", "inda", "idala", "indala",
            "සිට", "ඉඳන්", "ඉදන්", "ඉඳලා", "ඉදලා", "இருந்து", "இலிருந்து");
    /** After a place, as a separate word: "kandy ta". */
    public static final List<String> DESTINATION_AFTER = List.of("ta", "ata", "walata", "වලට", "ට", "க்கு");
    /** Endings attached to a Sinhala or Tamil place name. */
    public static final List<String> ORIGIN_SUFFIX = List.of("ருந்து", "සිට", "ඉඳන්", "ඉදන්", "ින්", "ෙන්");
    public static final List<String> DESTINATION_SUFFIX = List.of("ට", "க்கு", "கு", "வுக்கு");

    /**
     * City names in the three languages, keyed by the English name the zones use. A zone the Pricing service
     * adds later is still found by its own name and code; this only adds spellings.
     */
    public static final Map<String, List<String>> PLACES = places();

    private static Map<String, List<String>> places() {
        Map<String, List<String>> places = new LinkedHashMap<>();
        places.put("Colombo", List.of("colombo", "colombo city", "kolamba", "kolaba", "cmb", "කොළඹ", "கொழும்"));
        places.put("Kandy", List.of("kandy", "maha nuwara", "mahanuwara", "nuwara", "මහනුවර", "නුවර", "கண்டி"));
        places.put("Galle", List.of("galle", "galla", "gaalla", "ගාල්ල", "காலி"));
        places.put("Jaffna", List.of("jaffna", "yapanaya", "japanaya", "යාපනය", "யாழ்ப்பாண", "யாழ்"));
        places.put("Negombo", List.of("negombo", "meegamuwa", "migamuwa", "මීගමුව", "நீர்கொழும்"));
        places.put("Matara", List.of("matara", "මාතර", "மாத்தறை"));
        places.put("Kurunegala", List.of("kurunegala", "කුරුණෑගල", "குருநாகல்"));
        places.put("Anuradhapura", List.of("anuradhapura", "අනුරාධපුර", "அனுராதபுர"));
        places.put("Trincomalee", List.of("trincomalee", "trinco", "ත්රිකුණාමලය", "திருகோணமலை"));
        places.put("Batticaloa", List.of("batticaloa", "මඩකලපුව", "மட்டக்களப்பு"));
        places.put("Ratnapura", List.of("ratnapura", "රත්නපුර", "இரத்தினபுரி"));
        places.put("Nuwara Eliya", List.of("nuwara eliya", "නුවරඑළිය", "நுவரெலியா"));
        places.put("Badulla", List.of("badulla", "බදුල්ල", "பதுளை"));
        return Map.copyOf(places);
    }

    /** Words that follow "to" or "from" but are not places ("how much to send"). */
    public static final List<String> NOT_PLACES = List.of("send", "ship", "post", "deliver", "get", "know", "check",
            "see", "do", "pay", "book", "use", "track", "find", "ask", "be", "have", "go", "make", "the", "a", "an",
            "my", "me", "you", "your", "it", "its", "this", "that", "there", "here", "another", "other", "express",
            "standard", "kg", "kgs", "grams", "what", "which", "where", "how", "and", "or", "same", "city", "town",
            "price", "cost", "fee", "parcel", "parcels", "home", "office", "work", "us", "them", "him", "her",
            "instead", "please", "pls", "now", "today", "tomorrow", "only", "just", "much", "many", "more", "less",
            "change", "cancel", "pick", "collect", "order", "buy", "sell", "receive", "return", "reach", "contact",
            "call", "email", "talk", "speak", "update", "edit", "add", "remove", "login", "sign", "register",
            "create", "start", "finish", "end", "someone", "somebody", "friend", "mother", "father", "family");

    /** Lower case, no zero-width joiners, apostrophes dropped, other punctuation turned into spaces. */
    public static String normalise(String text) {
        if (text == null) return "";
        String lower = text.toLowerCase(Locale.ROOT).replace("‍", "").replace("‌", "")
                .replace("'", "").replace("’", "");
        String spaced = lower.replaceAll("[^\\p{L}\\p{M}\\p{N}.\\s]", " ").replaceAll("(?<!\\d)\\.|\\.(?!\\d)", " ");
        return spaced.replaceAll("\\s+", " ").trim();
    }

    /** Whether the normalised text contains the entry, following the rules in the class comment. */
    public static boolean matches(String normalised, String entry) {
        String word = normalise(entry.endsWith("*") ? entry.substring(0, entry.length() - 1) : entry);
        if (word.isEmpty()) return false;
        if (!isLatin(word)) return normalised.contains(word);
        return WORD_PATTERNS.computeIfAbsent(entry, key -> Pattern.compile("(?<![\\p{L}\\p{N}])"
                        + Pattern.quote(word) + (key.endsWith("*") ? "\\p{L}*" : "") + "(?![\\p{L}\\p{N}])"))
                .matcher(normalised).find();
    }

    public static boolean containsAny(String normalised, List<String> entries) {
        for (String entry : entries) {
            if (matches(normalised, entry)) return true;
        }
        return false;
    }

    public static boolean matchesAny(String normalised, List<Pattern> patterns) {
        for (Pattern pattern : patterns) {
            if (pattern.matcher(normalised).find()) return true;
        }
        return false;
    }

    /** True for text written only in Latin letters, digits and spaces. */
    public static boolean isLatin(String text) {
        return text.codePoints().allMatch(c -> c < 0x0250);
    }

    private static Pattern regex(String expression) {
        return Pattern.compile(expression);
    }
}
