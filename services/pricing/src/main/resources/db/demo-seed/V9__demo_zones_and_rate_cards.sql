-- Demo data for local development. Only the demo profile loads this folder (see application-demo.yml); a production
-- database starts empty and an administrator sets up its own zones and rate cards.
-- Safe to run on a database that already has some of this data: nothing that exists is changed or duplicated.

INSERT INTO zone (id, code, name, description)
SELECT gen_random_uuid(), v.code, v.name, v.description
FROM (VALUES
        ('COLOMBO', 'Colombo', 'Colombo and its suburbs'),
        ('KANDY',   'Kandy',   'Kandy and the hill country'),
        ('GALLE',   'Galle',   'Galle and the southern coast'),
        ('JAFFNA',  'Jaffna',  'Jaffna and the northern peninsula')
     ) AS v(code, name, description)
WHERE NOT EXISTS (SELECT 1 FROM zone z WHERE z.code = v.code);

-- One rate card for every route between the demo zones (LKR): cheaper inside a city, Express is 1.5 times the standard fee.
INSERT INTO rate_card (id, origin_zone_id, destination_zone_id, base_fee, per_kg_fee, small_surcharge, medium_surcharge,
                       large_surcharge, valid_from, valid_to, active, created_at, updated_at, express_multiplier)
SELECT gen_random_uuid(), o.id, d.id,
       CASE WHEN o.id = d.id THEN 250.00 ELSE 400.00 END, 80.00, 0.00, 60.00, 150.00,
       DATE '2025-01-01', NULL, TRUE, now(), now(), 1.50
FROM zone o
         CROSS JOIN zone d
WHERE o.code IN ('COLOMBO', 'KANDY', 'GALLE', 'JAFFNA')
  AND d.code IN ('COLOMBO', 'KANDY', 'GALLE', 'JAFFNA')
  AND NOT EXISTS (SELECT 1
                  FROM rate_card r
                  WHERE r.origin_zone_id = o.id
                    AND r.destination_zone_id = d.id
                    AND r.active
                    AND daterange(r.valid_from, r.valid_to, '[)') && daterange(DATE '2025-01-01', NULL, '[)'));

-- Neighbouring zones for the ZONE_BASED dispatch strategy (stored in both directions).
INSERT INTO zone_neighbour (zone_id, neighbour_id)
SELECT a.id, b.id
FROM zone a
         JOIN zone b ON (a.code, b.code) IN (('COLOMBO', 'KANDY'), ('KANDY', 'COLOMBO'),
                                             ('COLOMBO', 'GALLE'), ('GALLE', 'COLOMBO'))
ON CONFLICT DO NOTHING;
