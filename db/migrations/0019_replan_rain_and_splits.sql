-- =====================================================================
-- Migration 0019: what this app adds to the original schema.
--   * re-planning for rain, breakdown and leave, with the farmer's answer
--   * rain per village, for the 100 mm sowing rule
--   * a job finished by a second machine, as a linked booking
--   * stuck time with the engine off
--   * the mechanic's phone, the depot, login attempts, private farmer links
--   * which tool a waiting farmer wants
-- =====================================================================
BEGIN;

-- ---------- Re-plan ----------
CREATE TYPE replan_cause  AS ENUM ('rain', 'breakdown', 'leave');
CREATE TYPE replan_result AS ENUM ('moved', 'queued', 'failed');
CREATE TYPE replan_answer AS ENUM ('waiting', 'accepted', 'another_time');

CREATE TABLE replan (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cause         replan_cause NOT NULL,
    machine_id    integer      REFERENCES machine (id),
    operator_id   bigint       NULL,
    operator_role user_role    NOT NULL DEFAULT 'operator' CHECK (operator_role = 'operator'),
    starts_at     timestamptz  NOT NULL,
    ends_at       timestamptz  NOT NULL,
    note          text,
    created_by    bigint       NOT NULL REFERENCES app_user (id),
    created_at    timestamptz  NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at),
    CONSTRAINT replan_operator_fkey FOREIGN KEY (operator_id, operator_role) REFERENCES app_user (id, role),
    CONSTRAINT replan_names_what_stopped CHECK (
        (cause = 'breakdown') = (machine_id IS NOT NULL) AND (cause = 'leave') = (operator_id IS NOT NULL)
    )
);

CREATE TABLE replan_village (
    replan_id  bigint  NOT NULL REFERENCES replan (id) ON DELETE CASCADE,
    village_id integer NOT NULL REFERENCES village (id),
    PRIMARY KEY (replan_id, village_id)
);

CREATE TABLE replan_item (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    replan_id     bigint        NOT NULL REFERENCES replan (id) ON DELETE CASCADE,
    booking_id    bigint        NOT NULL REFERENCES booking (id),
    old_starts_at timestamptz   NOT NULL,
    new_starts_at timestamptz,
    result        replan_result NOT NULL,
    reason        text,
    -- Null when there is no new time to answer.
    answer        replan_answer,
    answered_at   timestamptz,
    CONSTRAINT replan_item_once UNIQUE (replan_id, booking_id),
    CONSTRAINT moved_has_new_time CHECK ((result = 'moved') = (new_starts_at IS NOT NULL AND answer IS NOT NULL)),
    CONSTRAINT answer_has_time CHECK ((answered_at IS NOT NULL) = (answer IS NOT NULL AND answer <> 'waiting'))
);
CREATE INDEX replan_item_booking_idx ON replan_item (booking_id);

-- ---------- Rain ----------
CREATE TABLE rainfall (
    village_id integer      NOT NULL REFERENCES village (id),
    rained_on  date         NOT NULL,
    mm         numeric(6,1) NOT NULL CHECK (mm >= 0 AND mm <= 1000),
    entered_by bigint       NOT NULL REFERENCES app_user (id),
    entered_at timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (village_id, rained_on)
);

-- ---------- One field finished by two machines ----------
-- UNIQUE, so a double tap cannot make two follow-on jobs.
ALTER TABLE booking
    ADD COLUMN continues_booking_id bigint UNIQUE REFERENCES booking (id),
    ADD CONSTRAINT booking_does_not_continue_itself CHECK (continues_booking_id <> id);

-- The farmer pays a minimum once for the field, not once for each machine.
CREATE OR REPLACE FUNCTION copy_minimum_charge_to_booking() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.continues_booking_id IS NOT NULL THEN
        NEW.minimum_charge := 0;
    ELSIF TG_OP = 'UPDATE' AND NEW.rental_service_id = OLD.rental_service_id THEN
        NEW.minimum_charge := OLD.minimum_charge;
    ELSE
        SELECT minimum_charge INTO NEW.minimum_charge FROM rental_service WHERE id = NEW.rental_service_id;
    END IF;
    RETURN NEW;
END $$;

-- ---------- Stuck time ----------
-- With the engine off the meter never counted that time, so it must not be taken off the bill again.
ALTER TABLE job_card
    ADD COLUMN stuck_engine_on boolean NOT NULL DEFAULT true,
    DROP CONSTRAINT downtime_within_meter,
    ADD CONSTRAINT downtime_within_meter CHECK (
        hour_meter_end IS NULL OR NOT stuck_engine_on
        OR downtime_minutes <= (hour_meter_end - hour_meter_start) * 60
    );

CREATE OR REPLACE VIEW job_card_billable AS
SELECT jc.id AS job_card_id,
       b.id AS booking_id,
       b.farmer_id,
       rs.billing_unit,
       b.quoted_rate,
       (jc.hour_meter_end - jc.hour_meter_start) AS meter_hours,
       round(jc.downtime_minutes / 60.0, 2)      AS downtime_hours,
       q.billable_quantity,
       m.minimum_charge,
       greatest(m.minimum_charge - round(q.billable_quantity * b.quoted_rate, 2), 0) AS minimum_charge_adjustment,
       greatest(round(q.billable_quantity * b.quoted_rate, 2), m.minimum_charge) AS billable_amount
FROM job_card jc
JOIN booking b         ON b.id = jc.booking_id
JOIN rental_service rs ON rs.id = b.rental_service_id
CROSS JOIN LATERAL (
    SELECT CASE rs.billing_unit
               WHEN 'hour' THEN greatest(round((jc.hour_meter_end - jc.hour_meter_start)
                    - CASE WHEN jc.stuck_engine_on THEN jc.downtime_minutes / 60.0 ELSE 0 END, 2), 0)
               WHEN 'acre' THEN jc.area_covered_acres
           END AS billable_quantity
) q
CROSS JOIN LATERAL (
    -- A field that another machine went on to finish is not a small job, so no minimum on its first part.
    SELECT CASE WHEN EXISTS (SELECT 1 FROM booking next WHERE next.continues_booking_id = b.id AND next.status <> 'cancelled')
                THEN 0::numeric(10,2) ELSE b.minimum_charge END::numeric(10,2) AS minimum_charge
) m
WHERE jc.farmer_confirmed_at IS NOT NULL;

-- ---------- Settings: exactly one row ----------
CREATE TABLE app_settings (
    id             boolean PRIMARY KEY DEFAULT true CHECK (id),
    mechanic_name  text NOT NULL CHECK (length(trim(mechanic_name)) > 0),
    mechanic_phone text NOT NULL CHECK (mechanic_phone ~ '^[6-9][0-9]{9}$'),
    -- Where machines and operators start the day.
    depot_latitude  numeric(9,6) NOT NULL CHECK (depot_latitude BETWEEN -90 AND 90),
    depot_longitude numeric(9,6) NOT NULL CHECK (depot_longitude BETWEEN -180 AND 180)
);

-- ---------- Private farmer links ----------
ALTER TABLE farmer ADD COLUMN link_version integer NOT NULL DEFAULT 1 CHECK (link_version > 0);

-- ---------- Tools: sprayers and pumps wait in separate lines ----------
ALTER TABLE booking ADD COLUMN tool_kind tool_kind;

CREATE OR REPLACE VIEW booking_queue AS
SELECT b.id AS booking_id,
       b.rental_service_id,
       row_number() OVER (PARTITION BY b.rental_service_id, b.tool_kind
                          ORDER BY b.queue_priority DESC, b.queued_at, b.id) AS queue_position,
       b.farmer_id,
       f.village_id,
       b.preferred_date,
       b.queued_at,
       b.queue_priority,
       b.queue_override_reason,
       b.tool_kind
FROM booking b
JOIN farmer f ON f.id = b.farmer_id
WHERE b.status = 'queued';

-- ---------- Wrong PINs, counted here because the app runs on many servers ----------
CREATE TABLE login_attempt (
    key        text        PRIMARY KEY,
    tries      integer     NOT NULL,
    first_at   timestamptz NOT NULL
);

COMMIT;
