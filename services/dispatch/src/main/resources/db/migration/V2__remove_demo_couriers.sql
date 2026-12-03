-- V2__remove_demo_couriers.sql
-- Earlier versions seeded five demo couriers when the workload table was empty. They do not exist in the Courier
-- service and must never be offered for real parcels. Couriers that already hold assignments are kept, but offline.

DELETE FROM courier_workload
WHERE courier_id IN (
        'c0000001-0000-0000-0000-000000000001',
        'c0000002-0000-0000-0000-000000000002',
        'c0000003-0000-0000-0000-000000000003',
        'c0000004-0000-0000-0000-000000000004',
        'c0000005-0000-0000-0000-000000000005')
  AND NOT EXISTS (SELECT 1 FROM assignment a WHERE a.courier_id = courier_workload.courier_id);

UPDATE courier_workload
SET available = FALSE
WHERE courier_id IN (
        'c0000001-0000-0000-0000-000000000001',
        'c0000002-0000-0000-0000-000000000002',
        'c0000003-0000-0000-0000-000000000003',
        'c0000004-0000-0000-0000-000000000004',
        'c0000005-0000-0000-0000-000000000005');
