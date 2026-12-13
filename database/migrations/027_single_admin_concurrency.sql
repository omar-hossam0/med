-- The count in migration 002 cannot see another transaction's uncommitted
-- assignment. Keep its friendly error and let PostgreSQL arbitrate races.
-- Migration 001 generates a different role UUID in each database.
DO $migration$
DECLARE
    admin_id uuid;
BEGIN
    SELECT id INTO STRICT admin_id FROM roles WHERE name = 'admin';

    -- Refuse to build if duplicate assignments already exist. Never choose
    -- an administrator or modify existing accounts during a migration.
    EXECUTE format(
        'CREATE UNIQUE INDEX uq_user_roles_single_admin ON user_roles (role_id) WHERE role_id = %L::uuid',
        admin_id
    );
END;
$migration$;

COMMENT ON INDEX uq_user_roles_single_admin IS
    'At most one assignment for the seeded admin role. Rebuild if its UUID is ever replaced.';
