package lk.swiftdrop.webhook.delivery;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.Inet6Address;
import java.net.InetAddress;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** M-28: which addresses a webhook must never be delivered to. Literals only: nothing here touches DNS. */
class DestinationPolicyTest {

    @ParameterizedTest
    @ValueSource(strings = {
            // loopback, wildcard, "this network"
            "127.0.0.1", "127.255.255.254", "0.0.0.0", "0.1.2.3", "::1", "::",
            // private ranges
            "10.0.0.5", "10.255.255.255", "172.16.0.1", "172.31.255.255", "192.168.1.1", "192.168.255.255",
            // link-local, including the cloud metadata address
            "169.254.169.254", "169.254.0.1", "fe80::1", "fe80::a9fe:a9fe",
            // shared address space (carrier-grade NAT; Alibaba metadata is 100.100.100.200)
            "100.64.0.1", "100.100.100.200", "100.127.255.255",
            // multicast, broadcast, reserved
            "224.0.0.1", "239.255.255.250", "255.255.255.255", "240.0.0.1", "ff02::1", "ff05::2",
            // protocol assignments and benchmarking
            "192.0.0.8", "198.18.0.1", "198.19.255.255",
            // IPv6 unique local, which includes the AWS IPv6 metadata address
            "fc00::1", "fd12:3456:789a::1", "fd00:ec2::254",
            // IPv4 carried in IPv6
            "::ffff:127.0.0.1", "::ffff:10.1.2.3", "::ffff:169.254.169.254", "::127.0.0.1", "::10.0.0.1",
            "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe", "64:ff9b::a00:1", "2002:7f00:1::1", "2002:a9fe:a9fe::1"})
    void internalAddressesAreRefused(String literal) throws Exception {
        assertThat(DestinationPolicy.isInternal(InetAddress.getByName(literal))).as(literal).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "93.184.216.34", "8.8.8.8", "1.1.1.1", "203.0.113.10", "52.95.110.1",
            // just outside the ranges above
            "100.63.255.255", "100.128.0.1", "172.15.255.255", "172.32.0.1", "192.167.255.255", "192.169.0.1",
            "198.17.255.255", "198.20.0.1", "11.0.0.1", "9.255.255.255", "169.253.255.255", "169.255.0.1",
            "223.255.255.255", "126.255.255.255", "128.0.0.1",
            // IPv6
            "2606:2800:220:1:248:1893:25c8:1946", "2a00:1450:4001:81b::200e", "2001:4860:4860::8888",
            // public IPv4 carried in IPv6
            "::ffff:8.8.8.8", "::8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"})
    void publicAddressesAreAllowed(String literal) throws Exception {
        assertThat(DestinationPolicy.isInternal(InetAddress.getByName(literal))).as(literal).isFalse();
    }

    @Test
    void anIpv4MappedAddressThatWasNotUnwrappedIsJudgedByItsIpv4Part() throws Exception {
        byte[] mappedLoopback = {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, (byte) 0xFF, (byte) 0xFF, 127, 0, 0, 1};
        byte[] mappedMetadata = {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, (byte) 0xFF, (byte) 0xFF, (byte) 169, (byte) 254, (byte) 169, (byte) 254};
        byte[] mappedPublic = {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, (byte) 0xFF, (byte) 0xFF, 93, (byte) 184, (byte) 216, 34};

        assertThat(DestinationPolicy.isInternal(Inet6Address.getByAddress("a.example", mappedLoopback, -1))).isTrue();
        assertThat(DestinationPolicy.isInternal(Inet6Address.getByAddress("b.example", mappedMetadata, -1))).isTrue();
        assertThat(DestinationPolicy.isInternal(Inet6Address.getByAddress("c.example", mappedPublic, -1))).isFalse();
    }
}
