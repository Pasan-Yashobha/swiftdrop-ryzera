-- Which zones border each other. The Dispatch service (ZONE_BASED strategy) tries couriers of the neighbouring zones
-- when none is free in the pickup zone. The relation is symmetric: both directions are stored.
CREATE TABLE zone_neighbour (
    zone_id UUID NOT NULL REFERENCES zone(id),
    neighbour_id UUID NOT NULL REFERENCES zone(id),
    PRIMARY KEY (zone_id, neighbour_id),
    CHECK (zone_id <> neighbour_id)
);
CREATE INDEX zone_neighbour_by_neighbour ON zone_neighbour (neighbour_id);
