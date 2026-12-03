-- Pricing's zone ids of the accepted quote. They go into parcel.created (pickupZoneId, dropoffZoneId) for the
-- Reporting and Dispatch services. Null for parcels booked before this migration.
alter table parcels add column pickup_zone_id uuid;
alter table parcels add column dropoff_zone_id uuid;
