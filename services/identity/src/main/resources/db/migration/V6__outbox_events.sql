-- Transactional outbox: user.* events (docs/events/catalogue.md, consumed by the audit service) are written in the same
-- transaction as the change and published to RabbitMQ (exchange swiftdrop.events) by OutboxRelay.
-- Written to run unchanged on PostgreSQL 16 and H2 in PostgreSQL mode.

create table outbox_events (
    id            uuid                     primary key,
    event_id      varchar(64)              not null,
    event_type    varchar(100)             not null,
    aggregate_id  varchar(64)              not null,
    payload       varchar(4000)            not null,
    created_at    timestamp with time zone not null,
    published_at  timestamp with time zone,
    attempts      integer                  not null default 0,
    last_error    varchar(300),
    constraint uq_outbox_event_id unique (event_id)
);
create index ix_outbox_unpublished on outbox_events (published_at, created_at);
