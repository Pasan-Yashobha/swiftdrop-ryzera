package com.swiftdrop.reporting.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

/**
 * Typed configuration bound from the {@code reporting.*} namespace in
 * application.yaml.  All values fall back to safe defaults so the app
 * starts in a local dev environment without any env vars set.
 */
@ConfigurationProperties(prefix = "reporting")
public class AppProperties {

    /** IANA timezone used to bucket events into calendar days. */
    private String timezone = "Asia/Colombo";

    private Queues    queues    = new Queues();
    private Exchanges exchanges = new Exchanges();
    private Retry     retry     = new Retry();
    private Merchant  merchant  = new Merchant();
    private List<String> bindings = List.of("parcel.#", "courier.availability.changed");

    // ── Getters / setters ────────────────────────────────────────────────

    public String    getTimezone()  { return timezone;  }
    public void      setTimezone(String timezone) { this.timezone = timezone; }

    public Queues    getQueues()    { return queues;    }
    public void      setQueues(Queues queues) { this.queues = queues; }

    public Exchanges getExchanges() { return exchanges; }
    public void      setExchanges(Exchanges exchanges) { this.exchanges = exchanges; }

    public Retry     getRetry()     { return retry;     }
    public void      setRetry(Retry retry) { this.retry = retry; }

    public Merchant  getMerchant()  { return merchant;  }
    public void      setMerchant(Merchant merchant) { this.merchant = merchant; }

    public List<String> getBindings() { return bindings; }
    public void         setBindings(List<String> bindings) { this.bindings = bindings; }

    // ── Nested config records ────────────────────────────────────────────

    /**
     * The Merchant Service, asked which merchant account belongs to a signed-in merchant user (Identity tokens carry
     * only the user's id). A found merchant is remembered for {@code cacheTtlMs}.
     */
    public static class Merchant {
        private String baseUrl   = "http://merchant:8080";
        private int    timeoutMs = 3_000;
        private long   cacheTtlMs = 300_000;

        public String getBaseUrl()    { return baseUrl; }
        public void   setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }
        public int    getTimeoutMs()  { return timeoutMs; }
        public void   setTimeoutMs(int timeoutMs) { this.timeoutMs = timeoutMs; }
        public long   getCacheTtlMs() { return cacheTtlMs; }
        public void   setCacheTtlMs(long cacheTtlMs) { this.cacheTtlMs = cacheTtlMs; }
    }

    /**
     * How often a message whose processing fails is tried before it is dead-lettered. The wait between two
     * attempts starts at {@code initialIntervalMs} and is multiplied by {@code multiplier} up to {@code maxIntervalMs}.
     */
    public static class Retry {
        private int    maxAttempts       = 4;
        private long   initialIntervalMs = 500;
        private double multiplier        = 2.0;
        private long   maxIntervalMs     = 5_000;

        public int    getMaxAttempts()       { return maxAttempts; }
        public void   setMaxAttempts(int maxAttempts) { this.maxAttempts = maxAttempts; }
        public long   getInitialIntervalMs() { return initialIntervalMs; }
        public void   setInitialIntervalMs(long initialIntervalMs) { this.initialIntervalMs = initialIntervalMs; }
        public double getMultiplier()        { return multiplier; }
        public void   setMultiplier(double multiplier) { this.multiplier = multiplier; }
        public long   getMaxIntervalMs()     { return maxIntervalMs; }
        public void   setMaxIntervalMs(long maxIntervalMs) { this.maxIntervalMs = maxIntervalMs; }
    }

    public static class Queues {
        private String main = "reporting.q";
        private String dlq  = "reporting.dlq";

        public String getMain() { return main; }
        public void   setMain(String main) { this.main = main; }
        public String getDlq()  { return dlq;  }
        public void   setDlq(String dlq)   { this.dlq  = dlq;  }
    }

    public static class Exchanges {
        private String events = "swiftdrop.events";
        private String dlx    = "swiftdrop.dlx";

        public String getEvents() { return events; }
        public void   setEvents(String events) { this.events = events; }
        public String getDlx()    { return dlx;    }
        public void   setDlx(String dlx)       { this.dlx    = dlx;    }
    }
}
