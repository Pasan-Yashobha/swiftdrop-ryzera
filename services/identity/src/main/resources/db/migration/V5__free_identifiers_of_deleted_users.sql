-- email and google_id are unique across all rows, so a soft-deleted user used to keep them for ever and the person
-- could never sign up, reset a password or use Google sign-in again. Deleting a user now frees both (and drops the
-- personal data, see User.softDelete); this does the same for the users that were deleted before.
-- Written to run unchanged on PostgreSQL 16 and H2 in PostgreSQL mode.

update users
   set email         = 'deleted-' || cast(id as varchar(36)) || '@deleted.invalid',
       google_id     = null,
       password_hash = null,
       phone         = null,
       avatar_url    = null,
       full_name     = 'Deleted user'
 where deleted_at is not null
   and email not like 'deleted-%@deleted.invalid';
