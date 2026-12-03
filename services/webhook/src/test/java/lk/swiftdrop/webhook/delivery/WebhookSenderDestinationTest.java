package lk.swiftdrop.webhook.delivery;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import lk.swiftdrop.webhook.testsupport.TestHttpServer;
import lk.swiftdrop.webhook.testsupport.TestProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * M-28: the destination is checked again for every delivery, where the connection is made, and the connection goes to
 * the addresses that were checked. The receiver is a real server on 127.0.0.1; host names are resolved by a table so
 * that no DNS is involved.
 */
class WebhookSenderDestinationTest {

    private static final String HOST = "hook.example.test";

    private static WebhookSender strict(HostResolver resolver) {
        return new WebhookSender(TestProperties.with("http://merchant", 0, 500, 300, false), resolver);
    }

    private static WebhookSender lenient(HostResolver resolver) {
        return new WebhookSender(TestProperties.with("http://merchant", 0, 500, 300, true), resolver);
    }

    /** {@code HOST} resolves to the given literals; nothing else is known. */
    private static HostResolver resolving(String... literals) {
        return host -> {
            if (!host.equals(HOST)) {
                throw new UnknownHostException(host);
            }
            InetAddress[] addresses = new InetAddress[literals.length];
            for (int i = 0; i < literals.length; i++) {
                addresses[i] = InetAddress.getByName(literals[i]);
            }
            return addresses;
        };
    }

    private static void assertRefused(AttemptResult result) {
        assertThat(result.kind()).isEqualTo(AttemptResult.Kind.PERMANENT);
        assertThat(result.error()).isEqualTo("destination not allowed");
        assertThat(result.httpStatus()).isNull();
        assertThat(result.durationMs()).isZero();
        assertThat(result.requestHeaders()).isNull();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "127.0.0.1", "127.255.255.254", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1",
            "169.254.169.254", "169.254.0.1", "100.64.0.1", "100.100.100.200", "0.0.0.0", "0.1.2.3", "224.0.0.1",
            "255.255.255.255", "240.0.0.1", "192.0.0.8", "198.18.0.1",
            "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "ff02::1",
            "::ffff:127.0.0.1", "::ffff:169.254.169.254", "::127.0.0.1", "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe",
            "2002:7f00:1::1"})
    void aHostThatResolvesToAnInternalAddressIsRefusedAndNothingIsSent(String address) throws Exception {
        try (TestHttpServer receiver = TestHttpServer.responding(200, "{}")) {
            AttemptResult result = strict(resolving(address))
                    .post("http://" + HOST + ":" + receiver.port() + "/hook", "{}", Map.of());

            assertRefused(result);
            assertThat(receiver.requests()).isEmpty();
        }
    }

    @Test
    void aHostIsRefusedWhenAnyOfItsAddressesIsInternal() throws Exception {
        try (TestHttpServer receiver = TestHttpServer.responding(200, "{}")) {
            AttemptResult result = strict(resolving("203.0.113.10", "127.0.0.1"))
                    .post("http://" + HOST + ":" + receiver.port() + "/hook", "{}", Map.of());

            assertRefused(result);
            assertThat(receiver.requests()).isEmpty();
        }
    }

    @Test
    void ipLiteralsInTheUrlAreJudgedLikeHostNames() throws Exception {
        WebhookSender sender = new WebhookSender(TestProperties.with("http://merchant", 0, 500, 300, false));
        try (TestHttpServer receiver = TestHttpServer.responding(200, "{}")) {
            for (String host : List.of("127.0.0.1", "[::1]", "[::ffff:127.0.0.1]")) {
                AttemptResult result = sender.post("http://" + host + ":" + receiver.port() + "/hook", "{}", Map.of());

                assertRefused(result);
            }
            // spellings of 127.0.0.1 that Java's URL syntax does not accept as a host at all: never sent either
            for (String host : List.of("2130706433", "127.1", "0x7f.1")) {
                AttemptResult result = sender.post("http://" + host + ":" + receiver.port() + "/hook", "{}", Map.of());

                assertThat(result.kind()).as(host).isEqualTo(AttemptResult.Kind.PERMANENT);
                assertThat(result.error()).as(host).isIn("invalid webhook url", "destination not allowed");
            }
            assertThat(receiver.requests()).isEmpty();
        }
    }

    @Test
    void ipv6LiteralsAreHandedToTheResolverWithoutBrackets() {
        List<String> asked = new CopyOnWriteArrayList<>();
        WebhookSender sender = strict(host -> {
            asked.add(host);
            return InetAddress.getAllByName(host);
        });

        AttemptResult result = sender.post("http://[::1]:8080/hook", "{}", Map.of());

        assertRefused(result);
        assertThat(asked).containsExactly("::1");
    }

    @Test
    void internalAddressesAreReachableWhenTheyAreAllowedForLocalDevelopment() throws Exception {
        try (TestHttpServer receiver = TestHttpServer.responding(200, "{\"ok\":true}")) {
            AttemptResult result = lenient(resolving("127.0.0.1"))
                    .post("http://" + HOST + ":" + receiver.port() + "/hooks/swiftdrop", "{\"a\":1}",
                            Map.of("X-Test", "1"));

            assertThat(result.kind()).isEqualTo(AttemptResult.Kind.SUCCESS);
            assertThat(receiver.requests()).singleElement().satisfies(request -> {
                assertThat(request.path()).isEqualTo("/hooks/swiftdrop");
                assertThat(request.body()).isEqualTo("{\"a\":1}");
                assertThat(request.header("X-Test")).isEqualTo("1");
            });
        }
    }

    @Test
    void theConnectionGoesToTheAddressThatWasResolved_AndTheHostHeaderStaysTheHostName() throws Exception {
        // HOST exists nowhere in DNS: the request can only arrive if the connection uses the resolver's answer
        try (TestHttpServer receiver = TestHttpServer.responding(200, "{}")) {
            AttemptResult result = lenient(resolving("127.0.0.1"))
                    .post("http://" + HOST + ":" + receiver.port() + "/hook", "{}", Map.of());

            assertThat(result.kind()).isEqualTo(AttemptResult.Kind.SUCCESS);
            assertThat(receiver.requests()).singleElement()
                    .satisfies(request -> assertThat(request.header("Host")).isEqualTo(HOST + ":" + receiver.port()));
        }
    }

    @Test
    void theHostIsResolvedOnceForAnAttemptAndNeverTwice() throws Exception {
        // DNS rebinding: the first answer is public, every later one points inside. Only the first may be used.
        AtomicInteger lookups = new AtomicInteger();
        HostResolver rebinding = host -> InetAddress.getAllByName(lookups.getAndIncrement() == 0
                ? "203.0.113.10" : "127.0.0.1");
        try (TestHttpServer receiver = TestHttpServer.responding(200, "{}")) {
            AttemptResult result = strict(rebinding)
                    .post("http://" + HOST + ":" + receiver.port() + "/hook", "{}", Map.of());

            // 203.0.113.10 (documentation range) is not routable, so the attempt fails; what matters is where it went
            assertThat(result.kind()).isEqualTo(AttemptResult.Kind.TEMPORARY);
            assertThat(result.error()).isIn("timeout", "connection failed");
            assertThat(lookups).hasValue(1);
            assertThat(receiver.requests()).isEmpty();
        }
    }

    @Test
    void anAddressOutsideTheForbiddenRangesIsAttempted() throws Exception {
        AttemptResult result = strict(resolving("203.0.113.10"))
                .post("http://" + HOST + ":9/hook", "{}", Map.of());

        assertThat(result.kind()).isEqualTo(AttemptResult.Kind.TEMPORARY);
        assertThat(result.error()).isIn("timeout", "connection failed");
    }

    @Test
    void everyAttemptResolvesTheHostAgain() throws Exception {
        AtomicInteger lookups = new AtomicInteger();
        HostResolver counting = host -> {
            lookups.incrementAndGet();
            return InetAddress.getAllByName("127.0.0.1");
        };
        try (TestHttpServer receiver = TestHttpServer.responding(200, "{}")) {
            WebhookSender sender = lenient(counting);

            sender.post("http://" + HOST + ":" + receiver.port() + "/hook", "{}", Map.of());
            sender.post("http://" + HOST + ":" + receiver.port() + "/hook", "{}", Map.of());

            assertThat(lookups).hasValue(2);
            assertThat(receiver.requests()).hasSize(2);
        }
    }

    @Test
    void aHostThatCannotBeResolvedIsATemporaryFailure() {
        AttemptResult result = strict(host -> {
            throw new UnknownHostException(host);
        }).post("http://" + HOST + "/hook", "{}", Map.of());

        assertThat(result.kind()).isEqualTo(AttemptResult.Kind.TEMPORARY);
        assertThat(result.error()).isEqualTo("connection failed");
        assertThat(result.httpStatus()).isNull();
    }

    @Test
    void urlsWithAnImpossiblePortAreNotTried() {
        WebhookSender sender = strict(resolving("203.0.113.10"));

        for (String url : List.of("http://" + HOST + ":0/hook", "http://" + HOST + ":70000/hook")) {
            AttemptResult result = sender.post(url, "{}", Map.of());

            assertThat(result.kind()).as(url).isEqualTo(AttemptResult.Kind.PERMANENT);
            assertThat(result.error()).as(url).isEqualTo("invalid webhook url");
        }
    }
}
