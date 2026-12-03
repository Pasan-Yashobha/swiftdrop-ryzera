package lk.swiftdrop.identity.config;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/** Settings of the event backbone: the exchange and the transactional outbox relay that publishes to it. */
@Validated
@ConfigurationProperties("swiftdrop")
public record EventProperties(
        @Valid @NotNull @DefaultValue Outbox outbox,
        @Valid @NotNull @DefaultValue Events events) {

    /**
     * @param enabled          switches the relay off (tests); events then stay in the outbox table
     * @param pollIntervalMs   pause between two relay runs
     * @param batchSize        events published per run
     * @param confirmTimeoutMs how long to wait for the broker's publisher confirm of one event
     */
    public record Outbox(
            @DefaultValue("true") boolean enabled,
            @DefaultValue("1000") @Min(10) long pollIntervalMs,
            @DefaultValue("50") @Min(1) int batchSize,
            @DefaultValue("5000") @Min(100) long confirmTimeoutMs) {
    }

    public record Events(@DefaultValue("swiftdrop.events") @NotBlank String exchange) {
    }
}
