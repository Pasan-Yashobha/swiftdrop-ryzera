package lk.swiftdrop.dispatch.testsupport;

import java.util.List;
import lk.swiftdrop.dispatch.config.AppProperties;

public final class TestProperties {

    public static final String INTERNAL_TOKEN = "test-internal-token";

    private TestProperties() {
    }

    public static AppProperties dispatchDefaults() {
        return properties("http://parcel.invalid", "http://pricing.invalid", INTERNAL_TOKEN, security(null, null, null));
    }

    public static AppProperties withStreamLimits(int maxEmitters, int ticketTtlSeconds) {
        return new AppProperties(new AppProperties.Dispatch(8, 10, 24, maxEmitters, ticketTtlSeconds, 5000),
                new AppProperties.Integration("http://parcel.invalid", "http://pricing.invalid", INTERNAL_TOKEN),
                security(null, null, null));
    }

    public static AppProperties withConfirmTimeout(long confirmTimeoutMs) {
        return new AppProperties(new AppProperties.Dispatch(8, 10, 24, 100, 60, confirmTimeoutMs),
                new AppProperties.Integration("http://parcel.invalid", "http://pricing.invalid", INTERNAL_TOKEN),
                security(null, null, null));
    }

    public static AppProperties integration(String parcelUrl, String pricingUrl, String internalToken) {
        return properties(parcelUrl, pricingUrl, internalToken, security(null, null, null));
    }

    public static AppProperties withSecurity(AppProperties.Security security) {
        return properties("http://parcel.invalid", "http://pricing.invalid", INTERNAL_TOKEN, security);
    }

    public static AppProperties.Security security(String jwksUri, String jwtIssuer, String devHmacSecret) {
        return new AppProperties.Security(jwksUri, devHmacSecret, List.of("http://localhost:4201"), jwtIssuer);
    }

    private static AppProperties properties(String parcelUrl, String pricingUrl, String internalToken,
                                            AppProperties.Security security) {
        return new AppProperties(new AppProperties.Dispatch(8, 10, 24, 100, 60, 5000),
                new AppProperties.Integration(parcelUrl, pricingUrl, internalToken), security);
    }
}
