package com.swiftdrop.reporting.testsupport;

import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

/**
 * Messages as the Parcel service publishes them: the envelope of its {@code OutboxService} (eventId, eventType,
 * version, occurredAt, producer, correlationId, aggregateId, data) around the data maps that
 * {@code ParcelService} builds, serialised as one JSON object; and parcel.assigned as Dispatch publishes it. Nothing
 * here is shaped for Reporting's convenience.
 */
public final class ParcelEnvelopes {

    private ParcelEnvelopes() {
    }

    /** One envelope as JSON text. {@code dataJson} is the JSON object that goes into {@code data}. */
    public static String envelope(String eventType, String occurredAt, UUID parcelId, String dataJson) {
        return """
                {"eventId":"%s","eventType":"%s","version":1,"occurredAt":"%s","producer":"parcel-service",\
                "correlationId":"%s","aggregateId":"%s","data":%s}"""
                .formatted(UUID.randomUUID(), eventType, occurredAt, UUID.randomUUID(), parcelId, dataJson);
    }

    /** The route and parcel details that Parcel puts into parcel.created for Tracking. */
    private static final String PARCEL_DETAILS = """
            "pickupCity":"Colombo","dropoffCity":"Kandy","size":"SMALL","weightKg":1.50,"serviceType":"STANDARD\"""";

    /**
     * parcel.created of a merchant booking as the Parcel service sends it when the quote did not name the zones:
     * ids, tracking number, route details, fee and currency.
     */
    public static String created(String occurredAt, UUID parcelId, String trackingNo, UUID merchantId) {
        return envelope("parcel.created", occurredAt, parcelId, """
                {"parcelId":"%s","trackingNo":"%s","merchantId":"%s",%s,"fee":"450.00","currency":"LKR"}"""
                .formatted(parcelId, trackingNo, merchantId, PARCEL_DETAILS));
    }

    /** parcel.created of a customer booking (customerId instead of merchantId). */
    public static String createdByCustomer(String occurredAt, UUID parcelId, String trackingNo, String customerId) {
        return envelope("parcel.created", occurredAt, parcelId, """
                {"parcelId":"%s","trackingNo":"%s","customerId":"%s",%s,"fee":"300.00","currency":"LKR"}"""
                .formatted(parcelId, trackingNo, customerId, PARCEL_DETAILS));
    }

    /** parcel.created with the zone ids of the route and the fee, which is what Reporting reads (M-25). */
    public static String createdWithZonesAndFee(String occurredAt, UUID parcelId, String trackingNo, UUID merchantId,
                                                UUID pickupZoneId, UUID dropoffZoneId, String fee) {
        return envelope("parcel.created", occurredAt, parcelId, """
                {"parcelId":"%s","trackingNo":"%s","merchantId":"%s",%s,"pickupZoneId":"%s","dropoffZoneId":"%s",\
                "fee":"%s","currency":"LKR"}"""
                .formatted(parcelId, trackingNo, merchantId, PARCEL_DETAILS, pickupZoneId, dropoffZoneId, fee));
    }

    /**
     * parcel.assigned as the Dispatch service publishes it (the only producer of this event): the body under
     * {@code data} and, for old consumers, once more under {@code payload}.
     */
    public static String assigned(String occurredAt, UUID parcelId, UUID courierId) {
        String data = """
                {"parcelId":"%s","courierId":"%s","strategy":"MANUAL","assignedBy":"d1111111-2222-4333-8444-555555555555"}"""
                .formatted(parcelId, courierId);
        return """
                {"eventId":"%s","eventType":"parcel.assigned","version":1,"occurredAt":"%s","producer":"dispatch-service",\
                "correlationId":"%s","aggregateId":"%s","data":%s,"payload":%s}"""
                .formatted(UUID.randomUUID(), occurredAt, UUID.randomUUID(), parcelId, data, data);
    }

    /** parcel.status.&lt;to&gt; (picked_up, in_transit, out_for_delivery, failed, ...). */
    public static String status(String occurredAt, UUID parcelId, String trackingNo, String from, String to,
                                UUID courierId, String customerId, UUID merchantId) {
        String merchant = merchantId == null ? "" : ",\"merchantId\":\"" + merchantId + "\"";
        return envelope("parcel.status." + to.toLowerCase(), occurredAt, parcelId, """
                {"parcelId":"%s","trackingNo":"%s","fromStatus":"%s","toStatus":"%s","courierId":"%s",\
                "customerId":"%s"%s}""".formatted(parcelId, trackingNo, from, to, courierId, customerId, merchant));
    }

    /** parcel.status.failed with the failure reason. */
    public static String failed(String occurredAt, UUID parcelId, String trackingNo, UUID courierId,
                                String customerId, String reason) {
        return envelope("parcel.status.failed", occurredAt, parcelId, """
                {"parcelId":"%s","trackingNo":"%s","fromStatus":"OUT_FOR_DELIVERY","toStatus":"FAILED",\
                "courierId":"%s","customerId":"%s","failureReason":"%s"}"""
                .formatted(parcelId, trackingNo, courierId, customerId, reason));
    }

    /** parcel.status.delivered with the pricing block and currency Parcel adds for DELIVERED. */
    public static String delivered(String occurredAt, UUID parcelId, String trackingNo, UUID courierId,
                                   String customerId, UUID merchantId) {
        return envelope("parcel.status.delivered", occurredAt, parcelId, """
                {"parcelId":"%s","trackingNo":"%s","fromStatus":"OUT_FOR_DELIVERY","toStatus":"DELIVERED",\
                "courierId":"%s","customerId":"%s","merchantId":"%s","deliveredAt":"%s",\
                "pricing":{"baseAmount":350.00,"weightAmount":50.00,"sizeAmount":0,"expressAmount":0,\
                "discountAmount":0,"totalAmount":400.00},"currency":"LKR"}"""
                .formatted(parcelId, trackingNo, courierId, customerId, merchantId, occurredAt));
    }

    /** parcel.cancelled of a customer parcel. */
    public static String cancelled(String occurredAt, UUID parcelId, String trackingNo, String customerId,
                                   String reason) {
        return envelope("parcel.cancelled", occurredAt, parcelId, """
                {"parcelId":"%s","trackingNo":"%s","customerId":"%s","reason":"%s"}"""
                .formatted(parcelId, trackingNo, customerId, reason));
    }

    /** The message as the broker hands it to the listener: the JSON bytes, nothing else. */
    public static Message message(String json) {
        return new Message(json.getBytes(StandardCharsets.UTF_8), new MessageProperties());
    }
}
