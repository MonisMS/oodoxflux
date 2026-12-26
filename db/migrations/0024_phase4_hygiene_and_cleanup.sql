-- =====================================================================
-- Migration 0024: Phase 4 — IST timezone defaults/views, missing CHECK
-- constraints, audit_log idempotency index, and D12 legacy table cleanup.
-- =====================================================================

BEGIN;

-- 1. IST timezone defaults & views
ALTER TABLE invoice
    ALTER COLUMN issued_on SET DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date;

CREATE OR REPLACE VIEW machine_diesel_check AS
SELECT m.id AS machine_id,
       m.code,
       date_trunc('week', fl.filled_at AT TIME ZONE 'Asia/Kolkata')::date AS week_starting,
       sum(fl.litres) AS litres_filled,
       max(fl.engine_hours_at_fill) - min(fl.engine_hours_at_fill) AS engine_hours_between_fills,
       round(sum(fl.litres) / nullif(max(fl.engine_hours_at_fill) - min(fl.engine_hours_at_fill), 0), 2) AS litres_per_hour
FROM fuel_log fl
JOIN machine m ON m.id = fl.machine_id
GROUP BY m.id, m.code, date_trunc('week', fl.filled_at AT TIME ZONE 'Asia/Kolkata');

CREATE OR REPLACE VIEW operator_hours AS
SELECT jc.operator_id,
       (jc.started_at AT TIME ZONE 'Asia/Kolkata')::date AS work_date,
       sum(jc.hour_meter_end - jc.hour_meter_start) AS meter_hours,
       sum(extract(epoch FROM (jc.ended_at - jc.started_at)) / 3600)::numeric(7,2) AS clock_hours
FROM job_card jc
WHERE jc.ended_at IS NOT NULL
GROUP BY jc.operator_id, (jc.started_at AT TIME ZONE 'Asia/Kolkata')::date;

-- 2. Missing CHECK constraints
ALTER TABLE replan
    ADD CONSTRAINT replan_ended_after_start_chk CHECK (ended_at IS NULL OR ended_at >= starts_at);

ALTER TABLE subsidy_claim
    ADD CONSTRAINT subsidy_claim_date_order_chk CHECK (
        (approved_on IS NULL OR submitted_on IS NULL OR approved_on >= submitted_on)
        AND (received_on IS NULL OR approved_on IS NULL OR received_on >= approved_on)
    );

ALTER TABLE booking_request
    ADD CONSTRAINT booking_request_handled_after_received_chk CHECK (
        handled_at IS NULL OR handled_at >= received_at
    );

-- 3. Partial expression index for fast payment / field-cash idempotency lookups
CREATE INDEX IF NOT EXISTS audit_log_payment_key_idx
    ON audit_log ((details->>'key'))
    WHERE action = 'payment.recorded' AND entity = 'payment';

-- 4. D12: Drop unused legacy tables, views, and columns
DROP VIEW IF EXISTS partner_wallet;
DROP VIEW IF EXISTS partner_wallet_line;
DROP TABLE IF EXISTS partner_payout;
ALTER TABLE machine DROP COLUMN IF EXISTS partner_equipment_id;
DROP TABLE IF EXISTS partner_equipment;
DROP TABLE IF EXISTS partner;
DROP TABLE IF EXISTS farmer_account;
DROP TABLE IF EXISTS payment_claim;
DROP TABLE IF EXISTS signup_request;
ALTER TABLE job_card DROP COLUMN IF EXISTS client_uuid;

COMMIT;
