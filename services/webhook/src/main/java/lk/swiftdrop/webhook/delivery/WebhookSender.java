package lk.swiftdrop.webhook.delivery;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.SSLException;
import lk.swiftdrop.webhook.config.AppProperties;
import org.apache.hc.client5.http.ConnectTimeoutException;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.classic.methods.HttpPost;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.HttpEntity;
import org.apache.hc.core5.http.io.entity.ByteArrayEntity;
import org.apache.hc.core5.util.Timeout;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * POSTs one webhook and classifies the answer. Redirects are never followed; connect and response share one deadline
 * (5 s by default); only the first 512 bytes of the response body are read. Failures are reduced to short fixed
 * phrases because exception messages can contain the URL.
 *
 * <p>The receiver's host name is resolved for every attempt, right where the connection is made, and the connection
 * goes to exactly the addresses that were checked: a host that resolves to a loopback, private, link-local (cloud
 * metadata) or other internal address is refused unless {@code swiftdrop.delivery.allow-private-hosts} is set (local
 * development). Checking the name once when the URL was saved is not enough, and neither is checking it and then
 * letting the HTTP client resolve it again (DNS rebinding): the name could point somewhere else the second time.
 * TLS still verifies the certificate against the host name of the URL.
 *
 * <ul>
 *   <li>2xx: success</li>
 *   <li>timeout, connection error, 5xx, 429, 408: temporary (retried)</li>
 *   <li>3xx, every other 4xx and a destination that is not allowed: permanent (the receiver will not accept it
 *       however often we try)</li>
 * </ul>
 */
@Component
public class WebhookSender {

    static final int SNIPPET_LIMIT = 512;

    private static final Logger log = LoggerFactory.getLogger(WebhookSender.class);
    private static final int MAX_CONNECTIONS = 64;

    private final CloseableHttpClient client;
    private final Duration timeout;
    private final ScheduledExecutorService deadlines = Executors.newSingleThreadScheduledExecutor(task -> {
        Thread thread = new Thread(task, "webhook-deadline");
        thread.setDaemon(true);
        return thread;
    });

    @Autowired
    public WebhookSender(AppProperties properties) {
        this(properties, HostResolver.SYSTEM);
    }

    WebhookSender(AppProperties properties, HostResolver resolver) {
        this.timeout = Duration.ofMillis(properties.delivery().timeoutMs());
        Timeout limit = Timeout.ofMilliseconds(timeout.toMillis());
        PoolingHttpClientConnectionManager connections = PoolingHttpClientConnectionManagerBuilder.create()
                .setDnsResolver(new VettingDnsResolver(resolver, properties.delivery().allowPrivateHosts()))
                .setDefaultConnectionConfig(ConnectionConfig.custom()
                        .setConnectTimeout(limit)
                        .setSocketTimeout(limit)
                        .build())
                .setMaxConnTotal(MAX_CONNECTIONS)
                .setMaxConnPerRoute(MAX_CONNECTIONS)
                .build();
        this.client = HttpClients.custom()
                .setConnectionManager(connections)
                // every attempt resolves the host again and opens its own connection
                .setConnectionReuseStrategy((request, response, context) -> false)
                .setDefaultRequestConfig(RequestConfig.custom()
                        .setConnectionRequestTimeout(limit)
                        .setResponseTimeout(limit)
                        .build())
                .disableRedirectHandling()
                .disableAutomaticRetries()
                .disableCookieManagement()
                .disableContentCompression()
                .build();
    }

    @PreDestroy
    void close() {
        deadlines.shutdownNow();
        try {
            client.close();
        } catch (IOException e) {
            log.debug("The HTTP client of the webhook sender did not close cleanly: {}", e.toString());
        }
    }

    public AttemptResult post(String url, String body, Map<String, String> headers) {
        URI target = parse(url);
        if (target == null) {
            return AttemptResult.notSent(AttemptResult.Kind.PERMANENT, "invalid webhook url");
        }
        HttpPost request = new HttpPost(target);
        headers.forEach(request::setHeader);
        request.setEntity(new ByteArrayEntity(body.getBytes(StandardCharsets.UTF_8), null));

        long start = System.nanoTime();
        AtomicBoolean timedOut = new AtomicBoolean();
        // One deadline for connecting, answering and the body, however slowly any of them goes.
        ScheduledFuture<?> deadline = deadlines.schedule(() -> {
            timedOut.set(true);
            request.cancel();
        }, timeout.toMillis(), TimeUnit.MILLISECONDS);
        try (ClassicHttpResponse response = client.executeOpen(null, request, null)) {
            return classify(response.getCode(), elapsedMillis(start), readSnippet(response.getEntity()));
        } catch (IOException | RuntimeException e) {
            if (timedOut.get()) {
                return failure(elapsedMillis(start), "timeout");
            }
            if (isBlocked(e)) {
                return AttemptResult.notSent(AttemptResult.Kind.PERMANENT, "destination not allowed");
            }
            if (e instanceof RuntimeException) {
                log.warn("A webhook request failed unexpectedly: {}", e.getClass().getSimpleName());
            }
            return failure(elapsedMillis(start), describe(e));
        } finally {
            deadline.cancel(false);
        }
    }

    private static URI parse(String url) {
        try {
            URI uri = URI.create(url);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            boolean usable = (scheme.equals("http") || scheme.equals("https")) && uri.getHost() != null
                    && uri.getPort() != 0 && uri.getPort() <= 65535;
            return usable ? uri : null;
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    static AttemptResult classify(int status, long durationMs, String snippet) {
        if (status >= 200 && status < 300) {
            return new AttemptResult(AttemptResult.Kind.SUCCESS, status, durationMs, null, snippet, null);
        }
        boolean temporary = status >= 500 || status == 429 || status == 408;
        String error = status >= 300 && status < 400 ? "unexpected redirect (HTTP " + status + ")" : "HTTP " + status;
        return new AttemptResult(temporary ? AttemptResult.Kind.TEMPORARY : AttemptResult.Kind.PERMANENT, status,
                durationMs, error, snippet, null);
    }

    /**
     * At most {@link #SNIPPET_LIMIT} bytes of the body; the rest is not read and the connection is dropped. A body
     * that breaks off after the status line still yields what was read: the status is what matters.
     */
    private static String readSnippet(HttpEntity entity) {
        if (entity == null) {
            return null;
        }
        byte[] buffer = new byte[SNIPPET_LIMIT];
        int read = 0;
        try (InputStream content = entity.getContent()) {
            while (read < SNIPPET_LIMIT) {
                int count = content.read(buffer, read, SNIPPET_LIMIT - read);
                if (count < 0) {
                    break;
                }
                read += count;
            }
        } catch (IOException | RuntimeException brokenOff) {
            // keep what arrived
        }
        if (read == 0) {
            return null;
        }
        String text = new String(buffer, 0, read, StandardCharsets.UTF_8);
        return text.length() > SNIPPET_LIMIT ? text.substring(0, SNIPPET_LIMIT) : text;
    }

    private static boolean isBlocked(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof BlockedDestinationException) {
                return true;
            }
        }
        return false;
    }

    private static String describe(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof SocketTimeoutException || cause instanceof ConnectTimeoutException
                    || cause instanceof HttpTimeoutException || cause instanceof TimeoutException) {
                return "timeout";
            }
            if (cause instanceof SSLException) {
                return "TLS handshake failed";
            }
        }
        return "connection failed";
    }

    private static AttemptResult failure(long durationMs, String error) {
        return new AttemptResult(AttemptResult.Kind.TEMPORARY, null, durationMs, error, null, null);
    }

    private static long elapsedMillis(long startNanos) {
        return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNanos);
    }

    /** The host resolves to an address a webhook must not be delivered to. */
    private static final class BlockedDestinationException extends UnknownHostException {

        BlockedDestinationException() {
            super("destination not allowed");
        }
    }

    /**
     * Resolves the host of a request and refuses it when any of its addresses is internal. The addresses that are
     * returned are the ones the connection is made to, so no second lookup can lead somewhere else.
     */
    private static final class VettingDnsResolver implements DnsResolver {

        private final HostResolver resolver;
        private final boolean allowPrivateHosts;

        VettingDnsResolver(HostResolver resolver, boolean allowPrivateHosts) {
            this.resolver = resolver;
            this.allowPrivateHosts = allowPrivateHosts;
        }

        @Override
        public InetAddress[] resolve(String host) throws UnknownHostException {
            InetAddress[] addresses = resolver.resolve(host.startsWith("[") && host.endsWith("]")
                    ? host.substring(1, host.length() - 1) : host);
            if (!allowPrivateHosts) {
                for (InetAddress address : addresses) {
                    if (DestinationPolicy.isInternal(address)) {
                        throw new BlockedDestinationException();
                    }
                }
            }
            return addresses;
        }

        @Override
        public String resolveCanonicalHostname(String host) {
            return host;
        }
    }
}
