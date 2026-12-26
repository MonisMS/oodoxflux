-- =====================================================================
-- Migration 0023: Phase 3 — farmer confirmation proof (D5),
-- overdue tool call/contact log, and subsidy claim rejection fields.
-- =====================================================================

BEGIN;

-- D5: Record how a farmer confirmed a completed job on the operator phone (or by office).
ALTER TABLE job_card
    ADD COLUMN farmer_confirm_method text
        CHECK (farmer_confirm_method IS NULL OR farmer_confirm_method IN ('signature', 'checkbox', 'office')),
    ADD COLUMN farmer_signature_path text;

-- Overdue tool contact/follow-up tracking (e.g. water pump kept for a week, not answering).
ALTER TABLE tool_checkout
    ADD COLUMN last_contact_at   timestamptz,
    ADD COLUMN last_contact_note text CHECK (last_contact_note IS NULL OR length(last_contact_note) <= 200);

-- Subsidy claim rejection date and reason.
ALTER TABLE subsidy_claim
    ADD COLUMN rejected_on      date,
    ADD COLUMN rejection_reason text CHECK (rejection_reason IS NULL OR length(rejection_reason) <= 300);

COMMIT;
