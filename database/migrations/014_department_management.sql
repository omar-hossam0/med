-- =============================================================================
-- Medora Healthcare — Migration 014: Department Management
-- =============================================================================
-- Resolves D-12 for the fields the existing Admin Departments screens edit.
--
-- Added:
--   departments.description / icon / display_order
--   doctor_profiles.department_id — organizational membership, one department
--     per doctor. This is deliberately separate from specialty_id: specialty is
--     the clinical credential, department is the organizational unit.
--   department_services — ordered service list per department.
--
-- Deliberately NOT added:
--   head_of_department, clinic location and photo storage. No existing screen
--   edits them and no reliable source of truth exists yet; the API returns
--   honest empties rather than inventing values.
--
-- Backfill:
--   Clinical departments already map 1:1 to a specialty, so every doctor whose
--   specialty has a department is placed in that department. Support
--   departments have no specialty and therefore start empty.
--
-- Do NOT add BEGIN/COMMIT: the migration runner wraps this file and its
-- schema_migrations row in one transaction.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. departments — display metadata the UI already edits
-- -----------------------------------------------------------------------------

ALTER TABLE departments
    ADD COLUMN description   VARCHAR(200) NOT NULL DEFAULT '',
    ADD COLUMN icon          VARCHAR(50)  NOT NULL DEFAULT 'activity',
    ADD COLUMN display_order INTEGER      NOT NULL DEFAULT 0;

ALTER TABLE departments
    ADD CONSTRAINT departments_description_length_check
        CHECK (char_length(description) <= 200),

    ADD CONSTRAINT departments_display_order_check
        CHECK (display_order >= 0);

CREATE INDEX idx_departments_display_order
    ON departments (display_order, name);

COMMENT ON COLUMN departments.description IS
    'Short Admin-facing description. Empty string means not supplied; the API never invents copy.';
COMMENT ON COLUMN departments.icon IS
    'UI icon key from the existing Departments module (heart, skin, baby, ...). Presentation metadata only.';
COMMENT ON COLUMN departments.display_order IS
    'Admin-defined ordering for the department list. Lower values appear first.';


-- -----------------------------------------------------------------------------
-- 2. doctor_profiles.department_id — organizational membership
-- -----------------------------------------------------------------------------
-- One department per doctor keeps the model simple and mirrors
-- staff_profiles.department_id. A doctor can be unassigned by setting NULL.
-- The specialty remains independent and is never rewritten by an assignment.

ALTER TABLE doctor_profiles
    ADD COLUMN department_id UUID NULL
        REFERENCES departments (id) ON DELETE SET NULL;

CREATE INDEX idx_doctor_profiles_department
    ON doctor_profiles (department_id);

-- Backfill from the existing clinical 1:1 mapping. Idempotent.
UPDATE doctor_profiles AS dp
SET department_id = d.id
FROM departments AS d
WHERE d.specialty_id = dp.specialty_id
  AND dp.department_id IS NULL;

COMMENT ON COLUMN doctor_profiles.department_id IS
    'Organizational department membership. NULL means unassigned. Does not change specialty_id; clinical and support departments may both contain doctors.';


-- -----------------------------------------------------------------------------
-- 3. department_services — ordered service list
-- -----------------------------------------------------------------------------

CREATE TABLE department_services (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    department_id UUID NOT NULL
                      REFERENCES departments (id) ON DELETE CASCADE,
    name          VARCHAR(150) NOT NULL,
    display_order INTEGER NOT NULL DEFAULT 0,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT department_services_name_check
        CHECK (char_length(btrim(name)) > 0),

    CONSTRAINT department_services_order_check
        CHECK (display_order >= 0)
);

-- Case-insensitive uniqueness within a department; "Consultation" and
-- "consultation" are the same service.
CREATE UNIQUE INDEX uq_department_services_name
    ON department_services (department_id, lower(name));

CREATE INDEX idx_department_services_department
    ON department_services (department_id, display_order);

DROP TRIGGER IF EXISTS trg_department_services_updated_at ON department_services;
CREATE TRIGGER trg_department_services_updated_at
    BEFORE UPDATE ON department_services
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE department_services IS
    'Admin-managed service list for a department. Presentation and operational metadata only; no clinical data.';
COMMENT ON COLUMN department_services.is_active IS
    'Soft-retired services remain for history but are not returned as current services.';


-- -----------------------------------------------------------------------------
-- 4. Keep the delete guard consistent with the new membership column
-- -----------------------------------------------------------------------------
-- The original guard only checked doctor_profiles.specialty_id. After this
-- migration a doctor can be assigned to a support department, so the guard must
-- also refuse deletion while any doctor references the department directly.

CREATE OR REPLACE FUNCTION prevent_department_delete()
RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM doctor_profiles WHERE department_id = OLD.id
    ) OR (
        OLD.specialty_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM doctor_profiles WHERE specialty_id = OLD.specialty_id
        )
    ) THEN
        RAISE EXCEPTION
            'Department "%" is assigned to one or more doctors and cannot be deleted.',
            OLD.name
            USING ERRCODE = 'restrict_violation';
    END IF;

    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION prevent_department_delete() IS
    'BEFORE DELETE guard: a department with assigned doctors cannot be removed.';
