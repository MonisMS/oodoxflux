-- =====================================================================
-- Migration 0022: putting mistakes right.
-- A wrong payment can be cancelled, late work can still be paid, finished jobs
-- no longer use up a machine's service hours, and bills always have a message.
-- =====================================================================
BEGIN;

-- A wrong payment is kept and marked, as a wrong bill is. It no longer counts anywhere.
ALTER TABLE payment
    ADD COLUMN cancelled_at  timestamptz,
    ADD COLUMN cancelled_by  bigint REFERENCES app_user (id),
    ADD COLUMN cancel_reason text,
    ADD CONSTRAINT payment_cancel_is_explained CHECK (
        (cancelled_at IS NULL AND cancelled_by IS NULL AND cancel_reason IS NULL)
        OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND length(trim(cancel_reason)) > 0)
    );

CREATE OR REPLACE VIEW farmer_balance AS
SELECT f.id AS farmer_id,
       f.full_name,
       f.phone,
       f.village_id,
       coalesce(billed.total, 0)                             AS total_billed,
       coalesce(paid.total, 0)                               AS total_paid,
       coalesce(billed.total, 0) - coalesce(paid.total, 0)   AS balance_due,
       billed.oldest_due_on
FROM farmer f
LEFT JOIN (
    SELECT i.farmer_id, sum(il.amount) AS total, min(i.due_on) AS oldest_due_on
    FROM invoice i
    JOIN invoice_line il ON il.invoice_id = i.id
    WHERE NOT i.is_void
    GROUP BY i.farmer_id
) billed ON billed.farmer_id = f.id
LEFT JOIN (
    SELECT farmer_id, sum(amount) AS total
    FROM payment
    WHERE cancelled_at IS NULL
    GROUP BY farmer_id
) paid ON paid.farmer_id = f.id;

-- Each job card is paid once, instead of each day. Work that a phone sends after payday is then still unpaid,
-- and goes on the next payout.
ALTER TABLE job_card ADD COLUMN payout_id bigint REFERENCES operator_payout (id) ON DELETE SET NULL;
CREATE INDEX job_card_payout_idx ON job_card (payout_id);

CREATE FUNCTION payout_takes_job_cards() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE job_card SET payout_id = NEW.id
    WHERE operator_id = NEW.operator_id AND payout_id IS NULL AND ended_at IS NOT NULL
      AND (started_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN NEW.period_start AND NEW.period_end;
    RETURN NULL;
END $$;
CREATE TRIGGER payout_takes_job_cards
    AFTER INSERT ON operator_payout
    FOR EACH ROW EXECUTE FUNCTION payout_takes_job_cards();

-- Payouts made so far, except for jobs whose finish arrived after the money was paid.
UPDATE job_card jc SET payout_id = p.id
FROM operator_payout p
WHERE p.operator_id = jc.operator_id AND jc.ended_at IS NOT NULL
  AND (jc.started_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p.period_start AND p.period_end
  AND NOT EXISTS (
      SELECT 1 FROM audit_log a
      WHERE a.action = 'job.sent_late' AND a.entity = 'booking' AND a.entity_id = jc.booking_id AND a.at > p.paid_at
  );

ALTER TABLE operator_payout DROP CONSTRAINT payout_no_overlap;

-- Hours still to run: only jobs that are not finished. A finished job that took less than its booked time kept the
-- rest as "planned" for ever, so machines were refused as due for service too early.
CREATE OR REPLACE FUNCTION machine_planned_engine_hours(p_machine_id integer, p_exclude_block_id bigint DEFAULT NULL)
RETURNS numeric
LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(greatest(g.block_hours - g.worked_hours, 0)), 0)
    FROM (
        SELECT sum(schedule_work_hours(ms.starts_at, ms.ends_at, ms.travel_minutes)) AS block_hours,
               (SELECT coalesce(sum(jc.counted_engine_hours), 0)
                FROM job_card jc
                WHERE jc.booking_id = ms.booking_id AND jc.machine_id = ms.machine_id) AS worked_hours
        FROM machine_schedule ms
        JOIN booking b ON b.id = ms.booking_id
        WHERE ms.machine_id = p_machine_id
          AND ms.kind = 'job'
          AND NOT ms.is_cancelled
          AND ms.id IS DISTINCT FROM p_exclude_block_id
          AND b.status IN ('scheduled', 'in_progress')
        GROUP BY ms.booking_id, ms.machine_id
    ) g
$$;

-- Billing stops without this message, and a database loaded before it was added to the seeds does not have it.
-- A new, empty database gets it from the seeds.
INSERT INTO message_template (code, language, body)
SELECT v.code, v.language::language_code, v.body
FROM (VALUES
    ('bill_ready', 'hi', '{farmer_name} जी, आपका ₹{amount} का बिल तैयार है। काम और खर्च का पूरा हिसाब देखें: {link}'),
    ('bill_ready', 'en', 'Hello {farmer_name}, your bill for ₹{amount} is ready. View the itemized bill: {link}')
) AS v(code, language, body)
WHERE EXISTS (SELECT 1 FROM message_template)
ON CONFLICT (code, language) DO NOTHING;

COMMIT;
