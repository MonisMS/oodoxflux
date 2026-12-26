-- =====================================================================
-- Migration 0023: the tool settlement view follows the bill, and every EMI is
-- saved with the month it pays for.
-- =====================================================================

BEGIN;

-- The same sums as server/tools/index.ts:
-- Late days are charged on their own line (IST calendar days).
-- Only damage is deducted from the ₹1,000 deposit; the rest is returned.
CREATE OR REPLACE VIEW tool_checkout_settlement AS
SELECT tc.id AS tool_checkout_id,
       tc.tool_id,
       tc.farmer_id,
       tc.due_back_at,
       tc.returned_at,
       (tc.returned_at IS NULL AND (now() AT TIME ZONE 'Asia/Kolkata')::date > (tc.due_back_at AT TIME ZONE 'Asia/Kolkata')::date) AS is_overdue_now,
       greatest(((coalesce(tc.returned_at, now()) AT TIME ZONE 'Asia/Kolkata')::date - (tc.due_back_at AT TIME ZONE 'Asia/Kolkata')::date), 0)::int AS late_days,
       greatest(((coalesce(tc.returned_at, now()) AT TIME ZONE 'Asia/Kolkata')::date - (tc.due_back_at AT TIME ZONE 'Asia/Kolkata')::date), 0) * tc.daily_rate AS late_fee,
       tc.damage_charge,
       tc.deposit_amount,
       greatest(tc.deposit_amount - tc.damage_charge, 0) AS refund_due,
       greatest(tc.damage_charge - tc.deposit_amount, 0) AS shortfall_to_khata
FROM tool_checkout tc;

-- Where each loan's EMIs start here, and which month each payment is for, late payments never shift the schedule or hide missed EMIs.
ALTER TABLE machine_loan
    ADD COLUMN first_tracked_due_on date;

WITH first_due AS (
    SELECT l.id,
           l.emi_day,
           (date_trunc('month', l.starts_on::timestamp)
             + make_interval(days => l.emi_day - 1)
             + CASE WHEN extract(day FROM l.starts_on) > l.emi_day THEN interval '1 month' ELSE interval '0' END)::date AS base_due,
           (SELECT min(e.spent_on) FROM expense e WHERE e.machine_loan_id = l.id AND e.category = 'loan_emi') AS first_paid,
           (SELECT min(a.at) FROM audit_log a WHERE a.action = 'loan.added' AND a.entity_id = l.id) AS added_at
    FROM machine_loan l
)
UPDATE machine_loan l
SET first_tracked_due_on = CASE
    WHEN fd.first_paid IS NOT NULL AND fd.first_paid >= (fd.base_due + interval '2 months')::date
         -- A loan added here in its first months was followed from the start, so its first payment was only late.
         AND (fd.added_at IS NULL OR fd.added_at >= fd.base_due + interval '2 months')
        THEN (date_trunc('month', fd.first_paid::timestamp) + make_interval(days => fd.emi_day - 1))::date
    ELSE fd.base_due
END
FROM first_due fd
WHERE fd.id = l.id;

ALTER TABLE machine_loan
    ALTER COLUMN first_tracked_due_on SET NOT NULL,
    ADD CONSTRAINT machine_loan_first_tracked_due_chk CHECK (first_tracked_due_on >= starts_on);

ALTER TABLE expense
    ADD COLUMN emi_due_on date,
    ADD CONSTRAINT expense_emi_due_only_for_loan CHECK (category = 'loan_emi' OR emi_due_on IS NULL);

WITH numbered AS (
    SELECT e.id,
           (l.first_tracked_due_on + make_interval(months => (row_number() OVER (PARTITION BY e.machine_loan_id ORDER BY e.spent_on, e.id) - 1)::int))::date AS due_on
    FROM expense e
    JOIN machine_loan l ON l.id = e.machine_loan_id
    WHERE e.category = 'loan_emi' AND e.emi_due_on IS NULL
)
UPDATE expense e
SET emi_due_on = n.due_on
FROM numbered n
WHERE n.id = e.id;

CREATE UNIQUE INDEX expense_loan_emi_due_unique
    ON expense (machine_loan_id, emi_due_on)
    WHERE category = 'loan_emi' AND emi_due_on IS NOT NULL;

COMMIT;
