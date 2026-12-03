package lk.swiftdrop.parcel.parcel;

/**
 * The body of {@code POST /internal/parcels} exactly as the Merchant service's {@code HttpParcelClient} sends it: no
 * {@code quoteId} (the Merchant service has no price; Parcel prices the booking itself). The Merchant side pins the
 * same text in {@code HttpParcelClientTest} of services/merchant, so a change on either side breaks one of the two.
 */
final class MerchantPayload {

    static final String JSON = """
            {"merchantId":"5f1a7a0e-23c4-4c52-8a61-6a2f8d9c4e01","externalRef":"ORDER-1001",
             "recipient":{"name":"Nimali Perera","phone":"+94771234567"},
             "pickup":{"addressLine":"12 Galle Rd","city":"Colombo","postalCode":"00300"},
             "dropoff":{"addressLine":"45 Temple St","city":"Kandy","postalCode":"20000"},
             "parcel":{"weightKg":2.50,"size":"SMALL","description":"Phone case"},
             "notes":"Call on arrival"}""";

    private MerchantPayload() {
    }
}
