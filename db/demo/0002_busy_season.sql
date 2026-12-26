-- A busy season on top of the story: over 250 more bookings in every state a screen can show, so the whole flow can be demonstrated.
-- The company's own fleet stays as in the brief. The extra machines belong to three partners, with ten more operators,
-- and the office is still two people. The company's own tractors get only a few jobs of yesterday and today, so the story's scenes keep working.
-- All dates follow now. Names, phones and amounts are made up (ASSUMPTION).
BEGIN;

-- ---------- Partners, their machines, and operators ----------

-- The sign-in PIN is the one the seed set, never the local 1234 on an online database.
INSERT INTO app_user (full_name, phone, role, password_hash, hourly_wage, created_at)
SELECT u.full_name, u.phone, u.role::user_role, (SELECT password_hash FROM app_user WHERE phone = '9000000030'), u.wage,
       pg_temp.demo_at(DATE '2026-11-05', TIME '10:00')
FROM (VALUES
    ('Balram Choudhary',  '9000000060', 'partner',  NULL), ('Savita Mandloi',   '9000000061', 'partner',  NULL),
    ('Imran Pathan',      '9000000062', 'partner',  NULL),
    ('Ganesh Rawat',      '9000000040', 'operator', 140), ('Santosh Bhil',     '9000000041', 'operator', 140),
    ('Arjun Kushwah',     '9000000042', 'operator', 130), ('Irfan Shaikh',     '9000000043', 'operator', 130),
    ('Deepak Mandloi',    '9000000044', 'operator', 140), ('Ramlal Barela',    '9000000045', 'operator', 130),
    ('Suresh Jat',        '9000000046', 'operator', 130), ('Pappu Katara',     '9000000047', 'operator', 130),
    ('Jagdish Panwar',    '9000000048', 'operator', 180), ('Nandkishor Meena', '9000000049', 'operator', 140)
) AS u(full_name, phone, role, wage);

INSERT INTO partner (user_id, village_id, upi_id)
SELECT pg_temp.demo_user(x.phone), v.id, x.upi
FROM (VALUES ('9000000060', 'Depalpur', 'balram.choudhary@upi'), ('9000000061', 'Sonkatch', 'savita.mandloi@upi'),
             ('9000000062', 'Dharampuri', 'imran.pathan@upi')) AS x(phone, village, upi)
JOIN village v ON v.name = x.village;

INSERT INTO partner_equipment (partner_id, machine_type_id, make_model, quantity, purchase_year, condition, status,
                               partner_share_percent, reviewed_by, reviewed_at, created_at)
SELECT pg_temp.demo_user(x.phone), mt.id, x.model, x.quantity, x.bought, 'good', 'approved', 70, pg_temp.demo_user('9000000021'),
       pg_temp.demo_at(DATE '2026-11-10', TIME '12:00'), pg_temp.demo_at(DATE '2026-11-08', TIME '12:00')
FROM (VALUES
    ('9000000060', 'tractor',    'Mahindra 575 DI',            3, 2022), ('9000000061', 'tractor',    'Swaraj 744 FE',          3, 2021),
    ('9000000062', 'tractor',    'Sonalika DI 745',            2, 2023), ('9000000060', 'rotavator',  '6 ft rotavator',         3, 2022),
    ('9000000061', 'rotavator',  '6 ft rotavator',             3, 2021), ('9000000062', 'rotavator',  '7 ft rotavator',         1, 2023),
    ('9000000060', 'seed_drill', '9-tyne seed drill',          2, 2022), ('9000000061', 'seed_drill', '11-tyne seed drill',     2, 2023),
    ('9000000062', 'straw_reaper', 'Tractor-mounted straw reaper', 1, 2023), ('9000000062', 'combine_harvester', '14 ft combine', 1, 2021)
) AS x(phone, type_code, model, quantity, bought)
JOIN machine_type mt ON mt.code = x.type_code;

-- TR-09 to TR-16, RV-09 to RV-15, SD-06 to SD-09, SR-03 and CH-03. TR-13 is close to its service.
INSERT INTO machine (code, machine_type_id, make_model, engine_hours, last_service_engine_hours, partner_equipment_id)
SELECT x.prefix || '-' || lpad((x.first - 1 + row_number() OVER (PARTITION BY x.type_code ORDER BY pe.id, n))::text, 2, '0'), mt.id, pe.make_model,
       CASE WHEN mt.has_engine THEN 1500 + 37 * row_number() OVER (PARTITION BY x.type_code ORDER BY pe.id, n) ELSE 0 END, 0, pe.id
FROM (VALUES ('tractor', 'TR', 9), ('rotavator', 'RV', 9), ('seed_drill', 'SD', 6), ('straw_reaper', 'SR', 3), ('combine_harvester', 'CH', 3)) AS x(type_code, prefix, first)
JOIN machine_type mt ON mt.code = x.type_code
JOIN partner_equipment pe ON pe.machine_type_id = mt.id AND pe.status = 'approved'
CROSS JOIN LATERAL generate_series(1, pe.quantity) AS n;
UPDATE machine SET last_service_engine_hours = engine_hours - CASE code WHEN 'TR-13' THEN 185 ELSE 60 END
WHERE partner_equipment_id IS NOT NULL AND engine_hours > 0;

INSERT INTO tool (code, kind, rental_service_id)
SELECT 'PMP-' || lpad(n::text, 2, '0'), 'water_pump', rs.id FROM generate_series(9, 16) AS n, rental_service rs WHERE rs.code = 'small_tools';

-- ---------- Helpers ----------

-- Farmers with no booking, request or tool yet. Each is used once.
CREATE TEMP TABLE more_farmer ON COMMIT DROP AS
SELECT f.id AS farmer_id, f.phone, v.name AS village, v.district_id, fl.id AS field_id, fl.area_acres AS acres, false AS used
FROM farmer f
JOIN village v ON v.id = f.village_id
JOIN LATERAL (SELECT id, area_acres FROM field WHERE farmer_id = f.id AND area_acres BETWEEN 1.5 AND 8 ORDER BY id LIMIT 1) fl ON true
WHERE f.farmer_group_id IS NULL AND f.phone BETWEEN '7000000004' AND '7000001200'
  AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.farmer_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM tool_checkout tc WHERE tc.farmer_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM booking_request br WHERE br.farmer_id = f.id OR br.caller_phone = f.phone);

CREATE FUNCTION pg_temp.more_pick(p_village text, p_least numeric DEFAULT 1.5) RETURNS more_farmer
LANGUAGE plpgsql AS $$
DECLARE v_row more_farmer;
BEGIN
    SELECT m.* INTO STRICT v_row FROM more_farmer m
    WHERE NOT m.used AND m.acres >= p_least
    ORDER BY m.village = p_village DESC, m.district_id = (SELECT district_id FROM village WHERE name = p_village LIMIT 1) DESC, m.farmer_id LIMIT 1;
    UPDATE more_farmer SET used = true WHERE farmer_id = v_row.farmer_id;
    RETURN v_row;
END
$$;

-- A request, and the booking made from it. Four in five came as a request; the rest were booked straight at the desk.
CREATE FUNCTION pg_temp.more_book(p_farmer bigint, p_field bigint, p_service text, p_crop text, p_day date, p_quantity numeric,
                                  p_status text, p_asked timestamptz, p_tool text DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
    v_request bigint;
    v_booking bigint;
    v_staff   bigint := pg_temp.demo_user(CASE WHEN p_farmer % 2 = 0 THEN '9000000021' ELSE '9000000022' END);
    v_done    timestamptz := least(p_asked + make_interval(mins => 6 + (p_farmer % 40)::int), now());
BEGIN
    IF p_farmer % 5 <> 0 THEN
        INSERT INTO booking_request (channel, caller_phone, farmer_id, rental_service_id, received_at, status, handled_by, handled_at)
        SELECT (ARRAY['missed_call', 'whatsapp_voice', 'call', 'missed_call', 'walk_in', 'whatsapp_voice', 'call'])[1 + p_farmer % 7]::request_channel,
               f.phone, f.id, rs.id, p_asked, 'booked', v_staff, v_done
        FROM farmer f, rental_service rs WHERE f.id = p_farmer AND rs.code = p_service
        RETURNING id INTO v_request;
    END IF;
    INSERT INTO booking (booking_request_id, farmer_id, field_id, rental_service_id, season_id, crop, preferred_date, queued_at, quoted_rate,
                         estimated_quantity, status, cancel_reason, created_by, created_at, tool_kind)
    SELECT v_request, p_farmer, p_field, rs.id, pg_temp.demo_season(p_day), p_crop::crop, p_day, p_asked, pg_temp.demo_rate(p_service, p_farmer, p_day),
           p_quantity, p_status::booking_status, CASE WHEN p_status = 'cancelled' THEN 'Farmer cancelled' END, v_staff, v_done, p_tool::tool_kind
    FROM rental_service rs WHERE rs.code = p_service
    RETURNING id INTO v_booking;
    RETURN v_booking;
END
$$;

-- A unit is a tractor with its operator. 1 to 8 are the company's own, 9 to 16 the partners', and 17 is their harvester.
CREATE FUNCTION pg_temp.more_operator(p_unit integer) RETURNS bigint
LANGUAGE sql STABLE AS $$ SELECT pg_temp.demo_user('90000000' || p_unit + CASE WHEN p_unit < 9 THEN 29 ELSE 31 END) $$;

CREATE FUNCTION pg_temp.more_machines(p_unit integer, p_service text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE p_service
        WHEN 'combine_harvester' THEN ARRAY['CH-03']
        WHEN 'straw_reaper'      THEN ARRAY['TR-16', 'SR-03']
        WHEN 'seed_drill'        THEN ARRAY['TR-' || lpad(p_unit::text, 2, '0'), 'SD-' || lpad((p_unit - 3)::text, 2, '0')]
        ELSE ARRAY['TR-' || lpad(p_unit::text, 2, '0'), 'RV-' || lpad(p_unit::text, 2, '0')] END
$$;

CREATE FUNCTION pg_temp.more_block(p_booking bigint, p_unit integer, p_service text, p_start timestamptz, p_hours numeric, p_drive integer) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO machine_schedule (machine_id, kind, booking_id, starts_at, ends_at, travel_minutes)
    SELECT id, 'job', p_booking, p_start - make_interval(mins => p_drive), p_start + p_hours * interval '1 hour', p_drive
    FROM machine WHERE code = ANY (pg_temp.more_machines(p_unit, p_service));
    INSERT INTO operator_schedule (operator_id, kind, booking_id, starts_at, ends_at)
    VALUES (pg_temp.more_operator(p_unit), 'job', p_booking, p_start - make_interval(mins => p_drive), p_start + p_hours * interval '1 hour');
$$;

-- Gives a waiting booking the first free unit from a day on. The database itself refuses a clash or a machine that is due for service.
CREATE FUNCTION pg_temp.more_place(p_booking bigint, p_service text, p_hours numeric, p_from date) RETURNS timestamptz
LANGUAGE plpgsql AS $$
DECLARE s record;
BEGIN
    FOR s IN SELECT d, slot, unit, pg_temp.demo_at(p_from + d, slot) AS start
             FROM generate_series(0, 5) AS d, unnest(ARRAY[TIME '07:30', TIME '11:30', TIME '15:30']) AS slot,
                  unnest(CASE WHEN p_service = 'seed_drill' THEN ARRAY[9, 10, 11] ELSE ARRAY[15, 13, 12, 11, 10, 9] END) AS unit
             ORDER BY d, slot, unit DESC LOOP
        CONTINUE WHEN s.start < now() + interval '1 hour';
        BEGIN
            PERFORM pg_temp.more_block(p_booking, s.unit, p_service, s.start, p_hours, 40);
            UPDATE booking SET status = 'scheduled' WHERE id = p_booking;
            RETURN s.start;
        EXCEPTION WHEN exclusion_violation OR check_violation THEN CONTINUE;
        END;
    END LOOP;
    RETURN NULL;
END
$$;

-- One bill for one or more agreed jobs, with the same lines the app writes.
CREATE FUNCTION pg_temp.more_bill(p_cards bigint[], p_at timestamptz) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v_bill bigint;
BEGIN
    INSERT INTO invoice (invoice_no, farmer_id, issued_on, due_on, created_by, created_at)
    SELECT 'DAR/2026-27/' || lpad((max(substring(i.invoice_no FROM '[0-9]+$')::int) + 1)::text, 6, '0'),
           (SELECT b.farmer_id FROM job_card jc JOIN booking b ON b.id = jc.booking_id WHERE jc.id = p_cards[1]),
           (p_at AT TIME ZONE 'Asia/Kolkata')::date, (p_at AT TIME ZONE 'Asia/Kolkata')::date + 30, pg_temp.demo_user('9000000022'), p_at
    FROM invoice i WHERE starts_with(i.invoice_no, 'DAR/2026-27/')
    RETURNING id INTO v_bill;
    INSERT INTO invoice_line (invoice_id, job_card_id, description, quantity, unit, rate)
    SELECT v_bill, jc.id, concat_ws(', ', CASE WHEN hi THEN rs.name_hi ELSE rs.name END, fl.label, to_char(jc.ended_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY'), m.code) || line.text,
           line.quantity, line.unit::line_unit, line.rate
    FROM job_card_billable v
    JOIN job_card jc ON jc.id = v.job_card_id JOIN machine m ON m.id = jc.machine_id
    JOIN booking b ON b.id = v.booking_id JOIN rental_service rs ON rs.id = b.rental_service_id
    JOIN farmer f ON f.id = b.farmer_id JOIN field fl ON fl.id = b.field_id
    CROSS JOIN LATERAL (SELECT f.preferred_language = 'hi' AS hi) lang
    CROSS JOIN LATERAL (VALUES
        (1, '', v.billable_quantity, v.billing_unit::text, v.quoted_rate),
        (2, CASE WHEN hi THEN ': न्यूनतम शुल्क समायोजन' ELSE ': minimum charge adjustment' END, 1, 'item', v.minimum_charge_adjustment),
        (3, CASE WHEN hi THEN ': फँसा समय, पैसे नहीं लगे' ELSE ': stuck time, not charged' END, round(jc.downtime_minutes / 60.0, 2), 'hour', 0)
    ) AS line(place, text, quantity, unit, rate)
    WHERE jc.id = ANY (p_cards) AND line.quantity > 0 AND (line.place <> 2 OR line.rate > 0)
    ORDER BY array_position(p_cards, jc.id), line.place;
    RETURN v_bill;
END
$$;

CREATE FUNCTION pg_temp.more_pay(p_farmer bigint, p_amount numeric, p_method text, p_at timestamptz) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO payment (farmer_id, amount, method, reference, received_at, received_by)
    SELECT p_farmer, p_amount, p_method::payment_method,
           CASE p_method WHEN 'upi' THEN '6360' || lpad(p_farmer::text, 8, '0') WHEN 'bank_transfer' THEN 'NEFT' || lpad(p_farmer::text, 8, '0') END,
           p_at, pg_temp.demo_user('9000000022') WHERE p_amount > 0
$$;

-- ---------- Ten days of work, today, and the week ahead ----------
INSERT INTO machine_schedule (machine_id, kind, starts_at, ends_at, note)
SELECT id, 'service', pg_temp.demo_at(pg_temp.demo_today() + 3, TIME '08:00'), pg_temp.demo_at(pg_temp.demo_today() + 3, TIME '14:00'), 'Service every 250 hours'
FROM machine WHERE code = 'TR-13';

DO $$
DECLARE
    v_village constant text[] := ARRAY['Depalpur', 'Betma', 'Sonkatch', 'Tonk Khurd', 'Dharampuri', 'Manawar', 'Mhow', 'Kannod', 'Bhaurasa', 'Sagore', 'Rajgarh',
                                       'Kukshi', 'Khategaon', 'Pipalrawan', 'Satwas', 'Chapda', 'Nevri', 'Udainagar', 'Sardarpur', 'Dahi', 'Bagh', 'Gandhwani'];
    s         record;
    v_f       more_farmer;
    v_service text;
    v_qty     numeric;     -- hours for the rotavator, acres for the rest
    v_hours   numeric;
    v_start   timestamptz;
    v_end     timestamptz;
    v_state   text;
    v_booking bigint;
    v_card    bigint;
    v_bill    bigint;
    v_total   numeric;
    v_age     interval;
    v_split   bigint;      -- the first part of a field that a second machine finished the next day
    v_first   bigint;
    v_next    bigint;
    v_cash    bigint;
    k         integer := 0;
BEGIN
    FOR s IN SELECT d, slot_no, unit, pg_temp.demo_today() + d AS day, (ARRAY[TIME '07:30', TIME '11:30', TIME '15:30'])[slot_no] AS slot
             FROM generate_series(-10, 6) AS d, generate_series(1, 3) AS slot_no, generate_series(1, 17) AS unit
             WHERE unit > 8 OR (d IN (-1, 0) AND slot_no = 2 AND unit IN (1, 4, 7, 8))
             ORDER BY d, slot_no, unit LOOP
        -- Past days are fairly full, tomorrow is full, and the days after it have more and more room.
        CONTINUE WHEN s.d < 0 AND s.unit > 8 AND (s.unit + s.d + 30 + s.slot_no * 2) % 7 >= 4 AND NOT (s.d = -5 AND s.unit = 11 AND s.slot_no = 2);
        CONTINUE WHEN s.d > 1 AND (s.unit * 3 + s.d + s.slot_no) % 6 >= 6 - s.d;
        CONTINUE WHEN s.unit = 14 AND (s.d >= 0 OR s.d = -1 AND s.slot_no = 3);   -- TR-14 broke down yesterday
        CONTINUE WHEN s.unit = 17 AND s.slot_no = 3;

        v_service := CASE WHEN s.unit = 17 THEN 'combine_harvester' WHEN s.unit = 16 THEN 'straw_reaper'
                          WHEN s.unit BETWEEN 9 AND 11 AND (s.d + s.slot_no + s.unit) % 2 = 0 THEN 'seed_drill'
                          WHEN s.unit = 12 AND s.d < -2 AND s.slot_no = 1 THEN 'seed_drill' ELSE 'tractor_rotavator' END;
        v_start := pg_temp.demo_at(s.day, s.slot) + ((s.unit % 3) * 45) * interval '1 minute';
        -- A job of the story may already be there.
        CONTINUE WHEN EXISTS (SELECT 1 FROM machine_schedule ms JOIN machine m ON m.id = ms.machine_id WHERE NOT ms.is_cancelled AND m.code = ANY (pg_temp.more_machines(s.unit, v_service))
                              AND tstzrange(ms.starts_at, ms.ends_at) && tstzrange(v_start - interval '40 minutes', v_start + interval '3 hours'))
                   OR EXISTS (SELECT 1 FROM operator_schedule os WHERE NOT os.is_cancelled AND os.operator_id = pg_temp.more_operator(s.unit)
                              AND tstzrange(os.starts_at, os.ends_at) && tstzrange(v_start - interval '40 minutes', v_start + interval '3 hours'));
        v_first := NULL;
        IF v_split IS NOT NULL AND s.d = -4 AND s.unit = 10 AND s.slot_no >= 1 THEN
            v_first := v_split; v_split := NULL; v_service := 'seed_drill';
            SELECT b.farmer_id, f.phone, v.name, v.district_id, b.field_id, fl.area_acres, true INTO v_f
            FROM booking b JOIN farmer f ON f.id = b.farmer_id JOIN village v ON v.id = f.village_id JOIN field fl ON fl.id = b.field_id WHERE b.id = v_first;
        ELSE
            v_f := pg_temp.more_pick(v_village[1 + (s.unit * 5 + s.d + 10) % 22], CASE WHEN v_service = 'combine_harvester' THEN 3 ELSE 1.5 END);
        END IF;
        v_qty := CASE v_service WHEN 'tractor_rotavator' THEN 1.5 + (v_f.farmer_id % 4) * 0.5
                                WHEN 'combine_harvester' THEN least(v_f.acres, 6) ELSE least(v_f.acres, 3) END;
        IF v_first IS NOT NULL THEN v_qty := 1.5; END IF;
        v_hours := CASE WHEN v_service = 'combine_harvester' THEN greatest(round(v_qty / 2, 1), 1) ELSE round(v_qty, 1) END;
        v_end := v_start + v_hours * interval '1 hour';
        v_state := CASE WHEN v_end < now() - interval '10 minutes' THEN 'completed' WHEN v_start < now() THEN 'in_progress' ELSE 'scheduled' END;
        -- TR-15 has not started a job whose time has come, so the office can see that it is late.
        IF s.unit = 15 AND s.d = 0 AND v_start < now() AND (s.slot_no = 3 OR v_state = 'in_progress') THEN v_state := 'scheduled'; END IF;

        BEGIN
            v_booking := pg_temp.more_book(v_f.farmer_id, v_f.field_id, v_service,
                CASE WHEN v_service = 'seed_drill' THEN 'wheat' WHEN v_service = 'tractor_rotavator' AND v_f.farmer_id % 2 = 0 THEN 'wheat' ELSE 'other' END,
                s.day, v_qty, v_state, least(v_start - interval '1 day' * (1 + v_f.farmer_id % 4) - interval '1 minute' * (v_f.farmer_id % 300), now() - interval '40 minutes'));
            IF v_first IS NOT NULL THEN
                UPDATE booking b SET booking_request_id = NULL, continues_booking_id = v_first, queued_at = f.queued_at, minimum_charge = 0
                FROM booking f WHERE b.id = v_booking AND f.id = v_first;
                DELETE FROM booking_request br WHERE br.farmer_id = v_f.farmer_id AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.booking_request_id = br.id);
            END IF;
            IF v_state = 'scheduled' THEN PERFORM pg_temp.more_block(v_booking, s.unit, v_service, v_start, v_hours, 40); CONTINUE; END IF;

            IF v_state = 'in_progress' THEN
                PERFORM pg_temp.more_block(v_booking, s.unit, v_service, v_start, v_hours, 40);
                INSERT INTO job_card (booking_id, machine_id, operator_id, started_at, hour_meter_start)
                SELECT v_booking, id, pg_temp.more_operator(s.unit), v_start, engine_hours
                FROM machine WHERE code = (pg_temp.more_machines(s.unit, v_service))[1];
                CONTINUE;
            END IF;
        EXCEPTION WHEN exclusion_violation OR check_violation THEN CONTINUE;   -- the machine is busy, or its service comes first
        END;

        -- Finished. The card comes before the calendar, so its hours do not count twice against the machine's service.
        k := k + 1;
        v_age := now() - v_end;
        INSERT INTO job_card (booking_id, machine_id, operator_id, started_at, ended_at, hour_meter_start, hour_meter_end, area_covered_acres, finished_field_photo_path)
        SELECT v_booking, id, pg_temp.more_operator(s.unit), v_start, v_end, engine_hours,
               engine_hours + CASE WHEN v_service = 'tractor_rotavator' AND k % 14 = 5 THEN 0.6 ELSE v_hours END,
               CASE WHEN v_service = 'tractor_rotavator' THEN v_f.acres ELSE v_qty END, format('uploads/job-cards/%s.jpg', v_booking)
        FROM machine WHERE code = (pg_temp.more_machines(s.unit, v_service))[1]
        RETURNING id INTO v_card;
        PERFORM pg_temp.more_block(v_booking, s.unit, v_service, v_start, v_hours, 40);
        INSERT INTO job_card_photo (job_card_id, photo_path, taken_at, uploaded_by)
        SELECT id, finished_field_photo_path, ended_at, operator_id FROM job_card WHERE id = v_card;
        INSERT INTO fuel_log (machine_id, job_card_id, litres, amount, engine_hours_at_fill, filled_at, filled_by)
        SELECT jc.machine_id, jc.id, l.litres, round(l.litres * 94.50, 2), jc.hour_meter_end, jc.ended_at + interval '5 minutes', jc.operator_id
        FROM job_card jc, LATERAL (SELECT round((jc.hour_meter_end - jc.hour_meter_start) * (CASE WHEN s.unit = 17 THEN 9 ELSE 4 END + (k % 5) * 0.15), 1) AS litres) l WHERE jc.id = v_card;

        -- A drill broke here five days ago: half the field was done, and TR-10 did the rest the next day.
        IF s.d = -5 AND s.unit = 11 AND v_split IS NULL AND v_service = 'seed_drill' THEN
            UPDATE booking SET estimated_quantity = v_qty + 1.5 WHERE id = v_booking;
            UPDATE job_card SET farmer_confirmed_at = ended_at + interval '10 minutes' WHERE id = v_card;
            v_split := v_booking;
            CONTINUE;
        END IF;

        -- Stuck in wet soil, with the engine on or off. Those minutes are not charged.
        IF k % 13 = 4 AND v_service = 'tractor_rotavator' AND k % 14 <> 5 THEN
            UPDATE job_card SET downtime_minutes = 30 + (k % 3) * 15, downtime_reason = (ARRAY['Stuck in wet black soil', 'Waited for the field gate to open', 'Rotavator blade changed'])[1 + k % 3],
                                stuck_engine_on = k % 2 = 0 WHERE id = v_card;
        END IF;

        -- Not agreed yet: the farmer has to answer, or says it is wrong.
        IF v_first IS NULL AND ((v_age < interval '40 hours' AND k % 6 IN (0, 1)) OR (v_age BETWEEN interval '40 hours' AND interval '4 days' AND k % 12 = 0)) THEN
            IF k % 5 = 1 AND v_service <> 'tractor_rotavator' THEN UPDATE job_card SET area_covered_acres = v_qty * 2 WHERE id = v_card; END IF;   -- far more than booked
            CONTINUE;
        END IF;
        IF v_first IS NULL AND ((v_age < interval '40 hours' AND k % 6 = 2) OR (v_age BETWEEN interval '40 hours' AND interval '5 days' AND k % 12 = 5)) THEN
            UPDATE job_card SET farmer_disputed_at = least(v_end + interval '50 minutes', now()),
                   farmer_dispute_note = (ARRAY['Only 2 acres were done, not all of it', 'The tractor stood for an hour and that is counted', 'One corner near the road is left'])[1 + v_f.farmer_id % 3] WHERE id = v_card;
            INSERT INTO audit_log (action, entity, entity_id, details, at)
            SELECT 'job.disputed', 'booking', v_booking, jsonb_build_object('about', (ARRAY['acres', 'stuck_time', 'other'])[1 + v_f.farmer_id % 3], 'note', farmer_dispute_note), farmer_disputed_at FROM job_card WHERE id = v_card;
            CONTINUE;
        END IF;
        -- The farmer did not agree at first, the office corrected the record, and then the farmer agreed.
        IF k % 16 = 9 THEN
            INSERT INTO audit_log (actor_id, action, entity, entity_id, details, at) VALUES
                (NULL, 'job.disputed', 'booking', v_booking, '{"about": "stuck_time", "note": "The tractor stood for half an hour"}', v_end + interval '30 minutes'),
                (pg_temp.demo_user('9000000021'), 'job.settled', 'booking', v_booking, '{"reason": "The operator says the farmer is right", "before": {"stuckMinutes": 0}, "after": {"stuckMinutes": 30}}', v_end + interval '70 minutes');
            UPDATE job_card SET downtime_minutes = 30, downtime_reason = 'Stood while the farmer moved a pipe' WHERE id = v_card;
        END IF;
        UPDATE job_card SET farmer_confirmed_at = least(v_end + CASE WHEN k % 16 = 9 THEN interval '2 hours' ELSE interval '8 minutes' END, now()) WHERE id = v_card;
        INSERT INTO audit_log (action, entity, entity_id, details, at)
        SELECT 'job.agreed', 'booking', v_booking, jsonb_build_object('on', CASE WHEN k % 3 = 0 THEN 'farmer_phone' ELSE 'operator_phone' END), farmer_confirmed_at FROM job_card WHERE id = v_card;

        -- Agreed, and ready to bill.
        CONTINUE WHEN v_first IS NULL AND ((v_age < interval '40 hours' AND k % 6 = 3) OR (v_age < interval '6 days' AND k % 12 = 7));
        v_bill := pg_temp.more_bill(CASE WHEN v_first IS NULL THEN ARRAY[v_card] ELSE ARRAY[(SELECT id FROM job_card WHERE booking_id = v_first), v_card] END,
                                    least(v_end + interval '3 hours', now()));
        SELECT round(sum(amount)) INTO v_total FROM invoice_line WHERE invoice_id = v_bill;
        v_start := least(v_end + interval '1 day', now());
        CASE WHEN k % 10 IN (0, 1) THEN PERFORM pg_temp.more_pay(v_f.farmer_id, v_total, 'upi', v_start);
             WHEN k % 10 = 2 THEN PERFORM pg_temp.more_pay(v_f.farmer_id, v_total, 'cash', v_start);
             WHEN k % 10 = 3 THEN PERFORM pg_temp.more_pay(v_f.farmer_id, v_total, 'bank_transfer', v_start);
             WHEN k % 10 = 4 THEN PERFORM pg_temp.more_pay(v_f.farmer_id, round(v_total / 2), 'upi', v_start);
             WHEN k % 10 = 5 THEN PERFORM pg_temp.more_pay(v_f.farmer_id, round(v_total / 2), 'cash', v_start);
             WHEN k % 10 IN (8, 9) THEN
                 -- Cash given to the operator in the field. The latest is still with the operator.
                 INSERT INTO field_cash (job_card_id, amount, collected_by, collected_at, handed_over_at, handed_over_to)
                 SELECT v_card, v_total, operator_id, least(v_end + interval '3 hours', now()), CASE WHEN v_age > interval '3 days' THEN v_end + interval '1 day' END,
                        CASE WHEN v_age > interval '3 days' THEN pg_temp.demo_user('9000000022') END FROM job_card WHERE id = v_card RETURNING id INTO v_cash;
                 INSERT INTO payment (farmer_id, amount, method, reference, received_at, received_by)
                 SELECT v_f.farmer_id, v_total, 'cash', 'FIELD CASH ' || v_cash, collected_at, collected_by FROM field_cash WHERE id = v_cash;
             ELSE NULL;   -- not paid yet
        END CASE;
    END LOOP;

    -- Outside working hours nobody would be in a field, so a few jobs are running whenever the demo is loaded.
    FOR s IN SELECT unit FROM generate_series(9, 13) AS unit
             WHERE (SELECT count(*) FROM job_card jc JOIN machine m ON m.id = jc.machine_id WHERE jc.ended_at IS NULL AND m.partner_equipment_id IS NOT NULL) < 4 LOOP
        v_f := pg_temp.more_pick('Mhow', 2);
        v_start := now() - make_interval(mins => 25 + s.unit * 5);
        BEGIN
            v_booking := pg_temp.more_book(v_f.farmer_id, v_f.field_id, 'tractor_rotavator', 'wheat', pg_temp.demo_today(), 2.5, 'in_progress', now() - interval '2 days');
            PERFORM pg_temp.more_block(v_booking, s.unit, 'tractor_rotavator', v_start, 2.5, 30);
            INSERT INTO job_card (booking_id, machine_id, operator_id, started_at, hour_meter_start)
            SELECT v_booking, id, pg_temp.more_operator(s.unit), v_start, engine_hours FROM machine WHERE code = 'TR-' || lpad(s.unit::text, 2, '0');
        EXCEPTION WHEN exclusion_violation OR check_violation THEN CONTINUE;
        END;
    END LOOP;

    -- TR-14 broke down yesterday in the middle of a field. The done part is agreed, and another machine comes for the rest.
    SELECT b.id, jc.id INTO v_booking, v_card FROM booking b JOIN job_card jc ON jc.booking_id = b.id JOIN machine m ON m.id = jc.machine_id
    WHERE m.code = 'TR-14' AND NOT EXISTS (SELECT 1 FROM invoice_line il WHERE il.job_card_id = jc.id) ORDER BY jc.ended_at DESC LIMIT 1;
    IF v_booking IS NOT NULL THEN
        UPDATE booking SET estimated_quantity = estimated_quantity + 1.5 WHERE id = v_booking;
        UPDATE job_card SET farmer_disputed_at = NULL, farmer_dispute_note = NULL, farmer_confirmed_at = ended_at + interval '15 minutes', area_covered_acres = round(area_covered_acres / 2, 1) WHERE id = v_card;
        DELETE FROM audit_log WHERE entity = 'booking' AND entity_id = v_booking AND action = 'job.disputed';
        INSERT INTO booking (farmer_id, field_id, rental_service_id, season_id, crop, preferred_date, queued_at, quoted_rate, estimated_quantity, created_by, continues_booking_id)
        SELECT farmer_id, field_id, rental_service_id, season_id, crop, preferred_date, queued_at, quoted_rate, 1.5, created_by, id FROM booking WHERE id = v_booking RETURNING id INTO v_next;
        PERFORM pg_temp.more_place(v_next, 'tractor_rotavator', 1.5, pg_temp.demo_today());
    END IF;
    UPDATE machine SET status = 'under_repair' WHERE code IN ('TR-14', 'SD-09');
    INSERT INTO maintenance_event (machine_id, kind, reported_at, reported_by, engine_hours, description, mechanic_contact, job_card_id)
    SELECT m.id, 'breakdown', pg_temp.demo_at(pg_temp.demo_today() - 1, TIME '15:00'), pg_temp.demo_user('9000000045'), m.engine_hours,
           'Hydraulic hose burst, the rotavator does not lift', 'Iqbal Mistri, 9000000050', v_card FROM machine m WHERE m.code = 'TR-14';
    INSERT INTO maintenance_event (machine_id, kind, reported_at, reported_by, engine_hours, description, mechanic_contact)
    SELECT id, 'repair', pg_temp.demo_at(pg_temp.demo_today() - 2, TIME '09:30'), pg_temp.demo_user('9000000022'), 0, 'Drive chain broken, new one ordered', 'Iqbal Mistri, 9000000050' FROM machine WHERE code = 'SD-09';
    INSERT INTO machine_schedule (machine_id, kind, starts_at, ends_at, note)
    SELECT id, 'breakdown', CASE code WHEN 'TR-14' THEN pg_temp.demo_at(pg_temp.demo_today() - 1, TIME '15:00') ELSE pg_temp.demo_at(pg_temp.demo_today() - 2, TIME '09:30') END,
           pg_temp.demo_at(pg_temp.demo_today() + 2, TIME '18:00'), 'In the workshop' FROM machine WHERE code IN ('TR-14', 'SD-09');
END
$$;

-- ---------- The queue: who waits, and why ----------
DO $$
DECLARE
    s         record;
    v_f       more_farmer;
    v_booking bigint;
BEGIN
    FOR s IN
        SELECT x.service, x.crop, x.tool, x.villages, n, x.least FROM (VALUES
            ('tractor_rotavator', 'wheat',   NULL,         ARRAY['Mhow', 'Betma', 'Kannod', 'Manawar', 'Chapda', 'Sagore'], 18, 1.5),
            ('seed_drill',        'wheat',   NULL,         ARRAY['Tonk Khurd', 'Kukshi', 'Pipalrawan'],                     8,  1.5),
            ('seed_drill',        'soybean', NULL,         ARRAY['Depalpur', 'Sonkatch', 'Badnawar', 'Bagli', 'Tirla', 'Kesur', 'Nalchha'], 26, 3),
            ('combine_harvester', 'other',   NULL,         ARRAY['Khategaon', 'Satwas'],                                    4,  3),
            ('straw_reaper',      'other',   NULL,         ARRAY['Satwas', 'Rajgarh'],                                      4,  1.5),
            ('small_tools',       NULL,      'water_pump', ARRAY['Nevri', 'Udainagar', 'Bagh', 'Dahi'],                     14, 1.5)
        ) AS x(service, crop, tool, villages, how_many, least), 
             -- Enough farmers wait to sow that the drills cannot reach them all, also where the story is an older one.
             LATERAL generate_series(1, CASE WHEN x.crop = 'soybean' THEN greatest(x.how_many, 64 - (SELECT count(*)::int FROM booking WHERE status = 'queued' AND crop = 'soybean')) ELSE x.how_many END) AS n
    LOOP
        v_f := pg_temp.more_pick(s.villages[1 + s.n % array_length(s.villages, 1)], s.least);
        v_booking := pg_temp.more_book(v_f.farmer_id, CASE WHEN s.tool IS NULL THEN v_f.field_id END, s.service, s.crop, pg_temp.demo_today() - 1 + s.n % 8,
                                       CASE WHEN s.tool IS NOT NULL THEN 1 + s.n % 3 WHEN s.crop = 'soybean' THEN v_f.acres ELSE least(v_f.acres, 4) END, 'queued',
                                       now() - interval '9 hours' - s.n * interval '47 minutes', s.tool);
        -- Moved up with a reason, or booked by someone else for the farmer.
        IF s.crop IS DISTINCT FROM 'soybean' AND s.n = 5 THEN
            UPDATE booking SET queue_priority = 5, queue_override_by = pg_temp.demo_user('9000000021'),
                   queue_override_reason = CASE WHEN s.tool IS NULL THEN 'Rain is forecast and the crop is lying in the field' ELSE 'The well motor failed and the crop is drying' END WHERE id = v_booking;
        ELSIF s.n = 3 THEN
            UPDATE booking SET booked_by_name = 'Son, Vikas', booked_by_phone = '7000009210' WHERE id = v_booking;
        END IF;
    END LOOP;

    -- Cancelled, each for its own reason.
    FOR s IN SELECT n, reason FROM unnest(ARRAY['Farmer used a neighbour''s tractor', 'Field is too wet, the farmer will call again', 'Booked twice by mistake', 'Price was too high for the farmer',
                    'Farmer is away for a wedding', 'Crop is not ready to cut', 'Field has no road for the machine', 'Farmer did not answer three calls', 'Work was done by the village group',
                    'Farmer wants it next month']) WITH ORDINALITY AS r(reason, n) LOOP
        v_f := pg_temp.more_pick('Sagore');
        v_booking := pg_temp.more_book(v_f.farmer_id, v_f.field_id, CASE WHEN s.n % 3 = 0 THEN 'seed_drill' ELSE 'tractor_rotavator' END, 'wheat', pg_temp.demo_today() - 6 + s.n::int, 2, 'cancelled', now() - s.n * interval '19 hours');
        UPDATE booking SET cancel_reason = s.reason WHERE id = v_booking;
    END LOOP;
END
$$;

-- A sarpanch booked six families at once. They share one request and the group's place in the queue.
DO $$
DECLARE
    v_request bigint;
    v_booking bigint;
    s         record;
BEGIN
    INSERT INTO booking_request (channel, caller_phone, farmer_id, farmer_group_id, rental_service_id, note, received_at, status, handled_by, handled_at)
    SELECT 'group', f.phone, f.id, g.id, rs.id, 'Six families want the rotavator in the same days', now() - interval '26 hours', 'booked', pg_temp.demo_user('9000000021'), now() - interval '25 hours'
    FROM farmer_group g JOIN farmer f ON f.id = g.leader_farmer_id, rental_service rs WHERE g.name = 'Kisan Samooh Kampel' AND rs.code = 'tractor_rotavator' RETURNING id INTO v_request;
    FOR s IN SELECT f.id, fl.id AS field FROM farmer f JOIN farmer_group g ON g.id = f.farmer_group_id JOIN LATERAL (SELECT id FROM field WHERE farmer_id = f.id ORDER BY id LIMIT 1) fl ON true
             WHERE g.name = 'Kisan Samooh Kampel' AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.farmer_id = f.id AND b.status NOT IN ('completed', 'cancelled')) ORDER BY f.id LIMIT 6 LOOP
        INSERT INTO booking (booking_request_id, farmer_id, field_id, rental_service_id, season_id, crop, preferred_date, queued_at, quoted_rate, estimated_quantity, created_by, created_at)
        SELECT v_request, s.id, s.field, rs.id, pg_temp.demo_season(pg_temp.demo_today()), 'wheat', pg_temp.demo_today() + 2, now() - interval '26 hours',
               pg_temp.demo_rate('tractor_rotavator', s.id, pg_temp.demo_today() + 2), 1.5, pg_temp.demo_user('9000000021'), now() - interval '25 hours'
        FROM rental_service rs WHERE rs.code = 'tractor_rotavator' RETURNING id INTO v_booking;
        PERFORM pg_temp.more_place(v_booking, 'tractor_rotavator', 1.5, pg_temp.demo_today() + 2);
    END LOOP;
END
$$;

-- ---------- The inbox: every way to ask, known and unknown callers ----------
INSERT INTO booking_request (channel, caller_phone, farmer_id, rental_service_id, note, received_at, status, handled_by, handled_at)
SELECT x.channel::request_channel, coalesce(f.phone, x.phone), f.id, rs.id, x.note, now() - x.ago * interval '1 minute', x.status::request_status,
       CASE WHEN x.status <> 'new' THEN pg_temp.demo_user('9000000022') END, CASE WHEN x.status <> 'new' THEN now() - x.ago * interval '1 minute' + interval '25 minutes' END
FROM (VALUES
    (1,  'missed_call',    NULL,         NULL,                NULL, 14, 'new'),
    (2,  'whatsapp_voice', NULL,         'combine_harvester', 'परसों 6 एकड़ की कटाई करवानी है', 22, 'new'),
    (3,  'call',           NULL,         'tractor_rotavator', 'कल 3 घंटे रोटावेटर चाहिए, नहर वाला खेत', 37, 'new'),
    (0,  'missed_call',    '7000009101', NULL,                NULL, 48, 'new'),
    (4,  'walk_in',        NULL,         'small_tools',       'Water pump for three days', 65, 'new'),
    (5,  'whatsapp_voice', NULL,         'seed_drill',        'बुधवार को 4 एकड़ गेहूँ की बोवनी', 83, 'new'),
    (0,  'call',           '7000009102', 'tractor_rotavator', 'New farmer from Betma, 5 bigha', 110, 'new'),
    (6,  'missed_call',    NULL,         NULL,                NULL, 135, 'new'),
    (7,  'call',           NULL,         'straw_reaper',      'Straw reaper after the harvest, 4 acres', 170, 'new'),
    (8,  'whatsapp_voice', NULL,         'tractor_rotavator', 'खेत गीला है, दो दिन बाद ट्रैक्टर भेजना', 200, 'new'),
    (0,  'missed_call',    '7000009103', NULL,                NULL, 1500, 'called_back'),
    (9,  'call',           NULL,         'seed_drill',        'Will decide after speaking to family', 1620, 'called_back'),
    (10, 'whatsapp_voice', NULL,         'combine_harvester', 'फसल अभी कच्ची है, अगले हफ्ते फिर बात करेंगे', 1900, 'called_back'),
    (11, 'walk_in',        NULL,         'tractor_rotavator', 'Asked for the price, will come back', 2700, 'called_back'),
    (12, 'missed_call',    NULL,         'tractor_rotavator', 'Did not pick up, call again in the evening', 2900, 'called_back'),
    (13, 'call',           NULL,         'tractor_rotavator', E'Field near the river\nDeclined: No road for the machine', 3000, 'declined'),
    (0,  'call',           '7000009104', 'combine_harvester', 'Declined: The village is outside our 40 villages', 3900, 'declined'),
    (14, 'whatsapp_voice', NULL,         'seed_drill',        'Declined: Wants half the usual price', 5200, 'declined'),
    (15, 'walk_in',        NULL,         'small_tools',       'Declined: Wants the sprayer without a deposit', 6100, 'declined'),
    (0,  'missed_call',    '7000009105', NULL,                'Declined: Wrong number', 7400, 'declined')
) AS x(n, channel, phone, service, note, ago, status)
LEFT JOIN rental_service rs ON rs.code = x.service
LEFT JOIN (SELECT farmer_id, row_number() OVER (ORDER BY farmer_id DESC) AS n FROM more_farmer WHERE NOT used) pick ON pick.n = x.n
LEFT JOIN farmer f ON f.id = pick.farmer_id
ORDER BY x.ago DESC;
UPDATE more_farmer SET used = true WHERE farmer_id IN (SELECT farmer_id FROM booking_request WHERE farmer_id IS NOT NULL);

INSERT INTO booking_request (channel, caller_phone, farmer_id, farmer_group_id, rental_service_id, note, received_at)
SELECT 'group', f.phone, f.id, g.id, rs.id, 'Four families want wheat sowing together', now() - interval '95 minutes'
FROM farmer_group g JOIN farmer f ON f.id = g.leader_farmer_id, rental_service rs WHERE g.name = 'Kisan Samooh Betma' AND rs.code = 'seed_drill';

-- ---------- Small tools: out, late, back in order, worn, damaged and lost ----------
DO $$
DECLARE
    s         record;
    v_f       more_farmer;
    v_booking bigint;
    v_out     bigint;
    v_from    timestamptz;
    v_due     timestamptz;
    v_back    timestamptz;
    v_bill    bigint;
    v_late    integer;
BEGIN
    FOR s IN SELECT * FROM (VALUES
        -- tool, days since it went out, days booked, days kept (NULL = still out), how it came back, damage, billed
        ('PMP-09', 2, 3, NULL, NULL, 0, false), ('PMP-10', 1, 2, NULL, NULL, 0, false), ('PMP-11', 3, 3, NULL, NULL, 0, false), ('PMP-12', 4, 2, NULL, NULL, 0, false), ('PMP-13', 0, 4, NULL, NULL, 0, false),
        ('SPR-14', 9, 2, 2, 'good', 0, true), ('SPR-15', 8, 2, 2, 'good', 0, true), ('SPR-16', 8, 3, 1, 'good', 0, true), ('SPR-17', 7, 2, 4, 'good', 0, true),
        ('SPR-18', 6, 2, 2, 'worn', 0, true), ('SPR-19', 5, 1, 1, 'good', 0, true), ('SPR-20', 4, 2, 2, 'good', 0, false), ('SPR-21', 3, 2, 2, 'good', 0, false),
        ('PMP-14', 7, 2, 2, 'good', 0, true), ('PMP-15', 9, 3, 6, 'lost', 4500, true), ('PMP-16', 6, 2, 3, 'damaged', 700, true)
    ) AS x(code, ago, days, kept, condition, damage, billed) LOOP
        v_f := pg_temp.more_pick('Rajgarh');
        v_from := CASE WHEN s.ago = 0 THEN now() - interval '30 minutes' ELSE pg_temp.demo_at(pg_temp.demo_today() - s.ago, TIME '09:30') END;
        v_due := pg_temp.demo_at(pg_temp.demo_today() - s.ago + s.days + 1, TIME '00:00') - interval '1 minute';
        v_back := pg_temp.demo_at(pg_temp.demo_today() - s.ago + s.kept, TIME '17:00');
        v_late := greatest(s.kept - s.days, 0);
        v_booking := pg_temp.more_book(v_f.farmer_id, NULL, 'small_tools', NULL, pg_temp.demo_today() - s.ago, s.days, 'completed', v_from - interval '20 hours', CASE WHEN s.code LIKE 'SPR%' THEN 'battery_sprayer' ELSE 'water_pump' END);
        INSERT INTO tool_checkout (tool_id, farmer_id, booking_id, checked_out_at, due_back_at, daily_rate, deposit_amount, deposit_method, condition_out, checked_out_by,
                                   returned_at, condition_in, damage_note, damage_charge, deposit_refunded, refund_method, checked_in_by)
        SELECT t.id, v_f.farmer_id, v_booking, v_from, v_due, 300, 1000, 'cash', 'good', pg_temp.demo_user('9000000022'), v_back, s.condition::tool_condition,
               CASE s.condition WHEN 'worn' THEN 'Nozzle is worn' WHEN 'lost' THEN 'Pump was stolen from the field' WHEN 'damaged' THEN 'Hose is cut' END, s.damage,
               CASE WHEN v_back IS NOT NULL THEN greatest(1000 - s.damage, 0) END, CASE WHEN v_back IS NOT NULL AND s.damage < 1000 THEN 'cash'::payment_method END,
               CASE WHEN v_back IS NOT NULL THEN pg_temp.demo_user('9000000022') END
        FROM tool t WHERE t.code = s.code RETURNING id INTO v_out;
        INSERT INTO tool_inspection (tool_checkout_id, stage, item, is_ok, note)
        SELECT v_out, stage, item, bad.is_ok, CASE WHEN NOT bad.is_ok THEN (SELECT damage_note FROM tool_checkout WHERE id = v_out) END
        FROM unnest(enum_range(NULL::inspection_stage)) AS stage, unnest(enum_range(NULL::tool_check_item)) AS item,
             LATERAL (SELECT stage = 'out' OR s.condition = 'good' OR item::text <> CASE s.condition WHEN 'worn' THEN 'blade_nozzle' WHEN 'lost' THEN 'body' ELSE 'tank_hose' END AS is_ok) bad
        WHERE stage = 'out' OR v_back IS NOT NULL;
        IF s.condition <> 'good' THEN UPDATE tool SET condition = s.condition::tool_condition WHERE code = s.code; END IF;
        IF s.billed THEN
            INSERT INTO invoice (invoice_no, farmer_id, issued_on, due_on, created_by, created_at)
            SELECT 'DAR/2026-27/' || lpad((max(substring(invoice_no FROM '[0-9]+$')::int) + 1)::text, 6, '0'), v_f.farmer_id, (v_back AT TIME ZONE 'Asia/Kolkata')::date,
                   (v_back AT TIME ZONE 'Asia/Kolkata')::date + 30, pg_temp.demo_user('9000000022'), v_back FROM invoice WHERE starts_with(invoice_no, 'DAR/2026-27/') RETURNING id INTO v_bill;
            INSERT INTO invoice_line (invoice_id, tool_checkout_id, description, quantity, unit, rate)
            SELECT v_bill, v_out, s.code || ': ' || l.text, l.quantity, l.unit::line_unit, l.rate
            FROM (VALUES ('rent', greatest(least(s.kept, s.days), 1), 'day', 300), ('late days', v_late, 'day', 300), ('damage beyond the deposit', 1, 'item', s.damage - 1000)) AS l(text, quantity, unit, rate)
            WHERE l.quantity > 0 AND l.rate > 0;
            IF s.ago % 2 = 0 THEN PERFORM pg_temp.more_pay(v_f.farmer_id, (SELECT sum(amount) FROM invoice_line WHERE invoice_id = v_bill), 'upi', least(v_back + interval '1 hour', now())); END IF;
        END IF;
    END LOOP;
END
$$;

-- ---------- Rain in the other villages: some are ready to sow, some are close, some are dry ----------
INSERT INTO rainfall (village_id, rained_on, mm, entered_by, entered_at)
SELECT v.id, pg_temp.demo_today() - d, round((CASE WHEN dry THEN 8 + v.id * 7 % 70 ELSE 104 + v.id * 11 % 60 END) * share, 1), pg_temp.demo_user('9000000021'),
       least(pg_temp.demo_at(pg_temp.demo_today() - d, TIME '08:30'), now())
FROM village v
CROSS JOIN LATERAL (SELECT v.id % 3 <> 0 OR EXISTS (SELECT 1 FROM booking b JOIN field f ON f.id = b.field_id WHERE f.village_id = v.id AND b.status = 'queued' AND b.crop = 'soybean') AS dry) state
CROSS JOIN (VALUES (12, 0.25), (8, 0.4), (5, 0.35), (1, 0.05)) AS r(d, share)
WHERE v.name NOT IN ('Hatod', 'Sanwer')
ON CONFLICT DO NOTHING;   -- rain that was fetched or typed in stays

-- ---------- Three re-plans: rain that is over, TR-14's breakdown, and an operator on leave ----------
DO $$
DECLARE
    v_plan  bigint;
    v_block bigint;
    s       record;
    -- Jobs of the coming days on the partners' machines. They stand for the ones that were moved.
    v_jobs  bigint[] := ARRAY(SELECT b.id FROM booking b JOIN machine_schedule ms ON ms.booking_id = b.id AND NOT ms.is_cancelled JOIN machine m ON m.id = ms.machine_id
                              WHERE b.status = 'scheduled' AND b.continues_booking_id IS NULL AND m.code BETWEEN 'TR-09' AND 'TR-15' AND ms.starts_at > now() + interval '20 hours' ORDER BY ms.starts_at LIMIT 7);
    v_old   bigint[] := ARRAY(SELECT b.id FROM booking b JOIN job_card jc ON jc.booking_id = b.id JOIN machine m ON m.id = jc.machine_id
                              WHERE m.partner_equipment_id IS NOT NULL AND b.status = 'completed' AND jc.ended_at BETWEEN now() - interval '5 days' AND now() - interval '3 days' ORDER BY jc.id LIMIT 5);
    v_wait  bigint[] := ARRAY(SELECT b.id FROM booking b JOIN rental_service rs ON rs.id = b.rental_service_id
                              WHERE b.status = 'queued' AND rs.code = 'tractor_rotavator' AND b.queue_priority = 0 ORDER BY b.id DESC LIMIT 3);
BEGIN
    INSERT INTO replan (cause, starts_at, ends_at, note, created_by, created_at, ended_at)
    VALUES ('rain', pg_temp.demo_at(pg_temp.demo_today() - 6, TIME '06:00'), pg_temp.demo_at(pg_temp.demo_today() - 4, TIME '06:00'), 'Heavy rain in the night', pg_temp.demo_user('9000000021'),
            pg_temp.demo_at(pg_temp.demo_today() - 6, TIME '06:20'), pg_temp.demo_at(pg_temp.demo_today() - 5, TIME '12:00')) RETURNING id INTO v_plan;
    INSERT INTO replan_village (replan_id, village_id)
    SELECT DISTINCT v_plan, f.village_id FROM booking b JOIN field f ON f.id = b.field_id WHERE b.id = ANY (v_old);
    INSERT INTO replan_item (replan_id, booking_id, old_starts_at, new_starts_at, result, answer, answered_at)
    SELECT v_plan, jc.booking_id, jc.started_at - interval '2 days', jc.started_at, 'moved', 'accepted', pg_temp.demo_at(pg_temp.demo_today() - 6, TIME '08:00') FROM job_card jc WHERE jc.booking_id = ANY (v_old);

    SELECT ms.id INTO v_block FROM machine_schedule ms JOIN machine m ON m.id = ms.machine_id WHERE m.code = 'TR-14' AND ms.kind = 'breakdown';
    INSERT INTO replan (cause, machine_id, starts_at, ends_at, note, created_by, created_at, machine_block_id, maintenance_event_id)
    SELECT 'breakdown', m.id, ms.starts_at, ms.ends_at, 'Hydraulic hose burst', pg_temp.demo_user('9000000021'), ms.starts_at + interval '10 minutes', ms.id, (SELECT max(id) FROM maintenance_event WHERE machine_id = m.id)
    FROM machine m JOIN machine_schedule ms ON ms.machine_id = m.id WHERE ms.id = v_block RETURNING id INTO v_plan;
    FOR s IN SELECT id, n FROM unnest(v_jobs[1:5]) WITH ORDINALITY AS j(id, n) LOOP
        INSERT INTO replan_item (replan_id, booking_id, old_starts_at, new_starts_at, result, answer, answered_at)
        SELECT v_plan, s.id, start - interval '4 hours', start, 'moved', CASE WHEN s.n % 2 = 0 THEN 'accepted' ELSE 'waiting' END::replan_answer, CASE WHEN s.n % 2 = 0 THEN now() - interval '1 hour' END
        FROM (SELECT min(starts_at + make_interval(mins => travel_minutes::int)) AS start FROM machine_schedule WHERE booking_id = s.id AND NOT is_cancelled) t;
    END LOOP;
    INSERT INTO replan_item (replan_id, booking_id, old_starts_at, result, reason) SELECT v_plan, id, pg_temp.demo_at(pg_temp.demo_today() + 1, TIME '09:00'), 'queued', 'STAFF_CHOICE' FROM unnest(v_wait[1:1]) AS id;
    INSERT INTO replan_item (replan_id, booking_id, old_starts_at, new_starts_at, result, answer, answered_at)
    SELECT v_plan, id, pg_temp.demo_at(pg_temp.demo_today() + 1, TIME '12:00'), pg_temp.demo_at(pg_temp.demo_today() + 2, TIME '12:00'), 'moved', 'another_time', now() - interval '50 minutes' FROM unnest(v_wait[2:2]) AS id;

    INSERT INTO operator_schedule (operator_id, kind, starts_at, ends_at, note)
    VALUES (pg_temp.demo_user('9000000049'), 'leave', pg_temp.demo_at(pg_temp.demo_today() + 1, TIME '00:00'), pg_temp.demo_at(pg_temp.demo_today() + 3, TIME '00:00'), 'His daughter''s wedding') RETURNING id INTO v_block;
    INSERT INTO replan (cause, operator_id, starts_at, ends_at, note, created_by, created_at, operator_block_id)
    SELECT 'leave', operator_id, starts_at, ends_at, note, pg_temp.demo_user('9000000022'), now() - interval '3 hours', id FROM operator_schedule WHERE id = v_block RETURNING id INTO v_plan;
    INSERT INTO replan_item (replan_id, booking_id, old_starts_at, new_starts_at, result, answer)
    SELECT v_plan, j.id, t.start - interval '1 day', t.start, 'moved', 'waiting' FROM unnest(v_jobs[6:7]) AS j(id),
           LATERAL (SELECT min(starts_at + make_interval(mins => travel_minutes::int)) AS start FROM machine_schedule WHERE booking_id = j.id AND NOT is_cancelled) t;
END
$$;

-- ---------- A bill with a mistake: cancelled with a reason, and made again ----------
DO $$
DECLARE v_bill bigint; v_card bigint; v_at timestamptz;
BEGIN
    SELECT i.id, max(il.job_card_id), i.created_at INTO v_bill, v_card, v_at FROM invoice i JOIN invoice_line il ON il.invoice_id = i.id JOIN job_card jc ON jc.id = il.job_card_id JOIN machine m ON m.id = jc.machine_id
    WHERE m.partner_equipment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.farmer_id = i.farmer_id) GROUP BY i.id HAVING count(DISTINCT il.job_card_id) = 1 ORDER BY i.id LIMIT 1;
    UPDATE invoice SET is_void = true, void_reason = 'The field name was wrong' WHERE id = v_bill;
    PERFORM pg_temp.more_bill(ARRAY[v_card], v_at + interval '20 minutes');
END
$$;

-- ---------- Costs of these days ----------
INSERT INTO expense (machine_id, category, amount, spent_on, note, recorded_by)
SELECT m.id, x.category::expense_category, x.amount, pg_temp.demo_today() - x.ago, x.note, pg_temp.demo_user('9000000022')
FROM (VALUES ('TR-14', 'repair', 1850, 1, 'Hydraulic hose, advance to the mechanic'), ('SD-09', 'repair', 1200, 2, 'Drive chain ordered'), ('RV-10', 'repair', 2400, 6, 'Blades sharpened and four replaced'),
             ('CH-03', 'other', 900, 4, 'Road permit'), (NULL, 'other', 1500, 3, 'Office electricity'), (NULL, 'other', 650, 7, 'Mobile recharge for operators')) AS x(code, category, amount, ago, note)
LEFT JOIN machine m ON m.code = x.code;

-- ---------- What the farmers were told ----------
-- Confirmations: most were sent, some wait for staff, and two failed. The farmer's link needs the app's secret, so these go without it.
INSERT INTO notification_outbox (channel, to_phone, template_code, language, body, dedupe_key, status, created_at, sent_at)
SELECT 'whatsapp', f.phone, 'booking_confirmed', f.preferred_language,
       regexp_replace(pg_temp.demo_message('booking_confirmed', f.preferred_language, jsonb_build_object(
           'farmer_name', f.full_name, 'service_name', CASE f.preferred_language WHEN 'hi' THEN rs.name_hi ELSE rs.name END,
           'date', to_char(os.starts_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY'), 'time', to_char((os.starts_at + interval '40 minutes') AT TIME ZONE 'Asia/Kolkata', 'HH24:MI'),
           'field_label', fl.label, 'acres', trim_scale(fl.area_acres), 'operator_name', u.full_name, 'operator_phone', u.phone)), '\s*(See your booking|अपनी बुकिंग देखें): \{link\}', ''),
       format('booking_confirmed:%s:slot:%s', b.id, os.id), st.status::outbox_status, st.at, CASE WHEN st.status = 'sent' THEN st.at + interval '3 minutes' END
FROM booking b JOIN operator_schedule os ON os.booking_id = b.id AND NOT os.is_cancelled JOIN app_user u ON u.id = os.operator_id
JOIN farmer f ON f.id = b.farmer_id JOIN field fl ON fl.id = b.field_id JOIN rental_service rs ON rs.id = b.rental_service_id
CROSS JOIN LATERAL (SELECT least(b.created_at + interval '10 minutes', now() - interval '4 minutes') AS at,
                           CASE WHEN b.status <> 'scheduled' THEN 'sent' WHEN b.id % 31 = 0 THEN 'failed' WHEN b.id % 5 = 0 THEN 'queued' ELSE 'sent' END AS status) st
WHERE u.phone BETWEEN '9000000040' AND '9000000049'
ORDER BY b.id;

COMMIT;
