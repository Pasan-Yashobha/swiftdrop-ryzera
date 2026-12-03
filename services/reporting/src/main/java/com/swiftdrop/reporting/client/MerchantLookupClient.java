package com.swiftdrop.reporting.client;

import java.util.Optional;
import java.util.UUID;

/**
 * Finds the merchant account of a signed-in merchant user. The reports are kept per merchant id, but the access
 * token Identity issues carries only the id of the user, not the one of the merchant.
 */
public interface MerchantLookupClient {

    /**
     * @param userId      the subject of the access token (cache key; never sent anywhere)
     * @param bearerToken the user's own access token, passed on to the Merchant Service as it is
     * @return the id of the user's merchant account; empty when the user has none
     * @throws MerchantLookupUnavailableException when the Merchant Service cannot answer
     */
    Optional<UUID> findMerchantId(String userId, String bearerToken);

    /** The Merchant Service did not give a usable answer: no merchant id may be guessed in that case. */
    class MerchantLookupUnavailableException extends RuntimeException {

        public MerchantLookupUnavailableException(String message) {
            super(message);
        }
    }
}
