-- 030_fix_test_orders_provenance_trigger.sql
--
-- The provenance trigger installed in 011 references NEW.source_type directly.
-- test_orders has no source_type column (its provenance is source_report_version_id
-- / source_proposal_id only), so every INSERT into test_orders failed with
-- "record \"new\" has no field \"source_type\"" — lab orders could never be stored.
--
-- Fix: read source_type defensively from the row's JSON representation. Behaviour
-- for every table that does have the column is unchanged.


CREATE OR REPLACE FUNCTION enforce_medical_record_provenance()
RETURNS TRIGGER AS $$
DECLARE
    v_entity   TEXT := TG_ARGV[0];
    v_patient  UUID;
    v_proposal RECORD;
    v_source   TEXT;
BEGIN
    IF TG_TABLE_NAME = 'test_results' THEN
        SELECT patient_user_id INTO v_patient
          FROM test_orders
         WHERE id = NEW.test_order_id;
    ELSE
        v_patient := NEW.patient_user_id;
    END IF;

    IF NEW.source_report_version_id IS NOT NULL THEN
        PERFORM assert_report_version_approved(NEW.source_report_version_id, TG_TABLE_NAME);
    END IF;

    v_source := to_jsonb(NEW) ->> 'source_type';

    IF v_source = 'agent_2_derived' AND NEW.source_proposal_id IS NULL THEN
        RAISE EXCEPTION '%: an agent_2_derived row requires an approved record_update_proposals row',
            TG_TABLE_NAME
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.source_proposal_id IS NOT NULL THEN
        SELECT * INTO v_proposal
          FROM record_update_proposals
         WHERE id = NEW.source_proposal_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION '%: proposal % does not exist', TG_TABLE_NAME, NEW.source_proposal_id
                USING ERRCODE = 'foreign_key_violation';
        END IF;

        IF v_proposal.status NOT IN ('approved', 'applied') THEN
            RAISE EXCEPTION '%: proposal % is %, not approved', TG_TABLE_NAME, NEW.source_proposal_id, v_proposal.status
                USING ERRCODE = 'check_violation';
        END IF;

        IF v_proposal.target_entity_type <> v_entity THEN
            RAISE EXCEPTION '%: proposal % targets %, not %', TG_TABLE_NAME, NEW.source_proposal_id, v_proposal.target_entity_type, v_entity
                USING ERRCODE = 'check_violation';
        END IF;

        IF v_proposal.patient_user_id <> v_patient THEN
            RAISE EXCEPTION '%: proposal % belongs to another patient', TG_TABLE_NAME, NEW.source_proposal_id
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

