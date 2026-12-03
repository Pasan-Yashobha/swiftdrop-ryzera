package lk.swiftdrop.webhook.delivery;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Arrays;

/**
 * Which addresses a webhook must never be delivered to: the ones that lead into our own network instead of to the
 * merchant. The judgement is made on resolved addresses, not on the text of the URL, so {@code 2130706433},
 * {@code 0x7f.1} or a host name that points at 127.0.0.1 are caught the same way.
 */
final class DestinationPolicy {

    private DestinationPolicy() {
    }

    /**
     * Loopback, wildcard, link-local (which includes the 169.254.169.254 cloud metadata address), site-local and
     * multicast addresses, plus "this network" (0.0.0.0/8), shared address space (100.64.0.0/10, used by some clouds
     * for metadata), IETF protocol assignments (192.0.0.0/24), benchmarking (198.18.0.0/15), the reserved class E
     * (240.0.0.0/4, which includes the broadcast address), the IPv6 unique-local range (fc00::/7, which includes the
     * AWS IPv6 metadata address) and IPv6 forms that carry an IPv4 address (IPv4-mapped, IPv4-compatible, NAT64
     * 64:ff9b::/96 and 6to4 2002::/16), judged by the IPv4 address they carry. Java usually turns an IPv4-mapped
     * address into a plain IPv4 one, but a resolver can hand out the IPv6 form.
     */
    static boolean isInternal(InetAddress address) {
        if (address.isLoopbackAddress() || address.isAnyLocalAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            return true;
        }
        byte[] octets = address.getAddress();
        if (address instanceof Inet4Address) {
            int first = octets[0] & 0xFF;
            int second = octets[1] & 0xFF;
            return first == 0
                    || (first == 100 && (second & 0xC0) == 64)
                    || (first == 192 && second == 0 && octets[2] == 0)
                    || (first == 198 && (second & 0xFE) == 18)
                    || first >= 240;
        }
        if ((octets[0] & 0xFE) == 0xFC) {
            return true;
        }
        byte[] embedded = embeddedIpv4(octets);
        return embedded != null && isInternal(ipv4(embedded));
    }

    private static byte[] embeddedIpv4(byte[] octets) {
        if (allZero(octets, 0, 12)
                || (allZero(octets, 0, 10) && octets[10] == (byte) 0xFF && octets[11] == (byte) 0xFF)) {
            return Arrays.copyOfRange(octets, 12, 16);                  // ::a.b.c.d (IPv4-compatible), ::ffff:a.b.c.d
        }
        if (octets[0] == 0x00 && octets[1] == 0x64 && octets[2] == (byte) 0xFF && octets[3] == (byte) 0x9B
                && allZero(octets, 4, 12)) {
            return Arrays.copyOfRange(octets, 12, 16);                  // 64:ff9b::a.b.c.d (NAT64)
        }
        if (octets[0] == 0x20 && octets[1] == 0x02) {
            return Arrays.copyOfRange(octets, 2, 6);                    // 2002:aabb:ccdd:: (6to4)
        }
        return null;
    }

    private static boolean allZero(byte[] octets, int from, int to) {
        for (int i = from; i < to; i++) {
            if (octets[i] != 0) {
                return false;
            }
        }
        return true;
    }

    private static InetAddress ipv4(byte[] octets) {
        try {
            return InetAddress.getByAddress(octets);
        } catch (UnknownHostException e) {
            throw new IllegalStateException("Four bytes are always a valid IPv4 address", e);
        }
    }
}
