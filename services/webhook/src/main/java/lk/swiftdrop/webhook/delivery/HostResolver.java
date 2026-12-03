package lk.swiftdrop.webhook.delivery;

import java.net.InetAddress;
import java.net.UnknownHostException;

/** Turns a host name into its addresses. Replaceable so that tests need no DNS. */
@FunctionalInterface
interface HostResolver {

    /** The system resolver. */
    HostResolver SYSTEM = InetAddress::getAllByName;

    InetAddress[] resolve(String host) throws UnknownHostException;
}
