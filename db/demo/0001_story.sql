-- The story for the live demo, on top of the seeds. Only `npm run demo:reset` runs this, so the tests keep their own data.
-- It uses the demo_* helpers of db/seeds/0004_demo_data.sql, which live as long as the connection.
-- All dates follow today in India. Names, phones and amounts are made up (ASSUMPTION).
BEGIN;

-- ---------- Helpers ----------

-- Farmers nobody has booked for: no group rate, no old jobs, no tools and no open request.
CREATE TEMP TABLE story_farmer ON COMMIT DROP AS
SELECT f.id AS farmer_id, v.name AS village, fl.id AS field_id, fl.area_acres AS acres,
       row_number() OVER (PARTITION BY v.name ORDER BY f.id) AS n, row_number() OVER (ORDER BY f.id) AS any_n
FROM farmer f
JOIN village v ON v.id = f.village_id
JOIN LATERAL (SELECT id, area_acres FROM field WHERE farmer_id = f.id ORDER BY id LIMIT 1) fl ON true
WHERE f.farmer_group_id IS NULL AND f.phone > '7000000003' AND fl.area_acres BETWEEN 2 AND 8
  AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.farmer_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM tool_checkout tc WHERE tc.farmer_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM booking_request br WHERE br.farmer_id = f.id OR br.caller_phone = f.phone);

CREATE FUNCTION pg_temp.story_book(p_farmer bigint, p_field bigint, p_service text, p_crop text, p_day date,
                                   p_quantity numeric, p_status text, p_asked timestamptz) RETURNS bigint
LANGUAGE sql AS $$
    INSERT INTO booking (farmer_id, field_id, rental_service_id, season_id, crop, preferred_date, queued_at, quoted_rate,
                         estimated_quantity, status, created_by, created_at, tool_kind)
    SELECT p_farmer, p_field, rs.id, pg_temp.demo_season(p_day), p_crop::crop, p_day, p_asked,
           pg_temp.demo_rate(p_service, p_farmer, p_day), p_quantity, p_status::booking_status,
           pg_temp.demo_user('9000000021'), p_asked, CASE WHEN rs.is_take_home THEN 'battery_sprayer'::tool_kind END
    FROM rental_service rs WHERE rs.code = p_service
    RETURNING id
$$;

-- The tractor, what it pulls and the operator. Work starts at p_start; the drive comes before it.
CREATE FUNCTION pg_temp.story_block(p_booking bigint, p_tractor text, p_pulled text, p_operator text,
                                    p_start timestamptz, p_hours numeric, p_drive integer) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO machine_schedule (machine_id, kind, booking_id, starts_at, ends_at, travel_minutes)
    SELECT id, 'job', p_booking, p_start - make_interval(mins => p_drive), p_start + p_hours * interval '1 hour', p_drive
    FROM machine WHERE code IN (p_tractor, p_pulled);
    INSERT INTO operator_schedule (operator_id, kind, booking_id, starts_at, ends_at)
    VALUES (pg_temp.demo_user(p_operator), 'job', p_booking, p_start - make_interval(mins => p_drive), p_start + p_hours * interval '1 hour');
$$;

-- A job done and agreed. p_paid is the part of the bill already paid; NULL means there is no bill yet.
CREATE FUNCTION pg_temp.story_done(p_farmer bigint, p_field bigint, p_service text, p_tractor text, p_pulled text,
                                   p_operator text, p_start timestamptz, p_hours numeric, p_paid numeric) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_day     date := (p_start AT TIME ZONE 'Asia/Kolkata')::date;
    v_end     timestamptz := p_start + p_hours * interval '1 hour';
    v_booking bigint;
    v_card    bigint;
    v_bill    bigint;
    v_litres  numeric := round(p_hours * 4.2, 1);
BEGIN
    v_booking := pg_temp.story_book(p_farmer, p_field, p_service, 'wheat', v_day, p_hours, 'completed', p_start - interval '2 days');
    -- The card comes before the calendar, so its hours do not count twice against the machine's service.
    -- One hour does one acre with the drill; the rotavator is billed by the hour.
    INSERT INTO job_card (booking_id, machine_id, operator_id, started_at, ended_at, hour_meter_start, hour_meter_end,
                          area_covered_acres, finished_field_photo_path, farmer_confirmed_at)
    SELECT v_booking, id, pg_temp.demo_user(p_operator), p_start, v_end, engine_hours, engine_hours + p_hours, p_hours,
           format('uploads/job-cards/%s.jpg', v_booking), v_end + interval '10 minutes'
    FROM machine WHERE code = p_tractor
    RETURNING id INTO v_card;
    PERFORM pg_temp.story_block(v_booking, p_tractor, p_pulled, p_operator, p_start, p_hours, 30);
    INSERT INTO job_card_photo (job_card_id, photo_path, taken_at, uploaded_by)
    SELECT id, finished_field_photo_path, ended_at, operator_id FROM job_card WHERE id = v_card;
    INSERT INTO fuel_log (machine_id, job_card_id, litres, amount, engine_hours_at_fill, filled_at, filled_by)
    SELECT machine_id, id, v_litres, round(v_litres * 94.50, 2), hour_meter_end, ended_at + interval '20 minutes', operator_id
    FROM job_card WHERE id = v_card;
    IF p_paid IS NULL THEN RETURN; END IF;

    INSERT INTO invoice (invoice_no, farmer_id, issued_on, due_on, created_by, created_at)
    SELECT 'DAR/2026-27/' || lpad((max(substring(invoice_no FROM '[0-9]+$')::int) + 1)::text, 6, '0'), p_farmer, v_day, v_day + 30,
           pg_temp.demo_user('9000000021'), v_end + interval '30 minutes'
    FROM invoice WHERE starts_with(invoice_no, 'DAR/2026-27/')
    RETURNING id INTO v_bill;
    INSERT INTO invoice_line (invoice_id, job_card_id, description, quantity, unit, rate)
    SELECT v_bill, v_card,
           concat_ws(', ', CASE f.preferred_language WHEN 'hi' THEN rs.name_hi ELSE rs.name END, fl.label, to_char(v_day, 'DD/MM/YYYY'), p_tractor),
           jcb.billable_quantity, jcb.billing_unit::text::line_unit, jcb.quoted_rate
    FROM job_card_billable jcb
    JOIN booking b ON b.id = jcb.booking_id
    JOIN rental_service rs ON rs.id = b.rental_service_id
    JOIN farmer f ON f.id = b.farmer_id
    JOIN field fl ON fl.id = b.field_id
    WHERE jcb.job_card_id = v_card;
    INSERT INTO payment (farmer_id, amount, method, received_at, received_by)
    SELECT p_farmer, round(sum(amount) * p_paid), 'cash', v_end + interval '40 minutes', pg_temp.demo_user('9000000021')
    FROM invoice_line WHERE invoice_id = v_bill HAVING round(sum(amount) * p_paid) > 0;
END
$$;

-- ---------- Rain: Hatod has 68 mm and Sanwer 110 mm, counted from 1 June ----------
INSERT INTO rainfall (village_id, rained_on, mm, entered_by, entered_at)
SELECT v.id, pg_temp.demo_today() - x.days_ago, x.mm, pg_temp.demo_user('9000000021'),
       least(pg_temp.demo_at(pg_temp.demo_today() - x.days_ago, TIME '08:30'), now())
FROM (VALUES ('Hatod', 9, 12), ('Hatod', 6, 14), ('Hatod', 3, 18), ('Hatod', 0, 24),
             ('Sanwer', 9, 22), ('Sanwer', 6, 26), ('Sanwer', 3, 24), ('Sanwer', 0, 38)) AS x(village, days_ago, mm)
JOIN village v ON v.name = x.village;

-- One soybean sowing waits in each village: Hatod's is refused for rain, Sanwer's can be given a time.
SELECT pg_temp.story_book(farmer_id, field_id, 'seed_drill', 'soybean', pg_temp.demo_today() + 1, least(acres, 4), 'queued',
                          pg_temp.demo_at(pg_temp.demo_today() - 1, TIME '08:00') + n * interval '9 minutes')
FROM story_farmer WHERE village IN ('Hatod', 'Sanwer') AND n = 1;

-- "What if it rains tomorrow?": more soybean farmers wait in dry villages, and four drills cannot reach them all in five days.
-- They asked after everyone else who waits for the drill, and none of them is one of the forty sprayer farmers below.
SELECT pg_temp.story_book(farmer_id, field_id, 'seed_drill', 'soybean', pg_temp.demo_today() + 3, acres, 'queued',
                          pg_temp.demo_at(pg_temp.demo_today() - 1, TIME '17:00') + i * interval '4 minutes')
FROM (SELECT farmer_id, field_id, acres, row_number() OVER (ORDER BY any_n DESC) AS i FROM story_farmer
      WHERE village IN ('Badnawar', 'Bagli', 'Barotha', 'Depalpur', 'Hatpipliya', 'Kesur', 'Nalchha', 'Sonkatch', 'Tirla')
        AND any_n > 150 AND acres >= 4 ORDER BY any_n DESC LIMIT 38) AS asking;

-- ---------- The rain day: six jobs tomorrow in the two wet villages, and two on the days after ----------
DO $$
DECLARE
    j record;
    v_booking bigint;
BEGIN
    FOR j IN
        SELECT x.*, sf.farmer_id, sf.field_id
        FROM (VALUES
            ('Hatod',  2, 'tractor_rotavator', 'TR-03', 'RV-03', '9000000032', 1, TIME '08:00', 3.0),
            ('Hatod',  3, 'tractor_rotavator', 'TR-05', 'RV-05', '9000000031', 1, TIME '09:00', 2.0),
            ('Hatod',  4, 'tractor_rotavator', 'TR-01', 'RV-01', '9000000030', 1, TIME '15:00', 2.0),
            ('Sanwer', 2, 'tractor_rotavator', 'TR-06', 'RV-06', '9000000035', 1, TIME '08:00', 3.0),
            ('Sanwer', 3, 'tractor_rotavator', 'TR-03', 'RV-03', '9000000032', 1, TIME '14:00', 3.0),
            ('Sanwer', 4, 'seed_drill',        'TR-08', 'SD-04', '9000000037', 1, TIME '15:00', 2.0),
            ('Rau',    2, 'tractor_rotavator', 'TR-04', 'RV-04', '9000000033', 2, TIME '08:00', 2.5),
            ('Rau',    3, 'seed_drill',        'TR-07', 'SD-02', '9000000036', 3, TIME '08:00', 2.0)
        ) AS x(village, n, service, tractor, pulled, operator, days, start, hours)
        JOIN story_farmer sf ON sf.village = x.village AND sf.n = x.n
    LOOP
        v_booking := pg_temp.story_book(j.farmer_id, j.field_id, j.service, 'wheat', pg_temp.demo_today() + j.days, j.hours, 'scheduled',
                                        pg_temp.demo_at(pg_temp.demo_today() - 3, TIME '09:00') + j.n * interval '17 minutes');
        PERFORM pg_temp.story_block(v_booking, j.tractor, j.pulled, j.operator,
                                    pg_temp.demo_at(pg_temp.demo_today() + j.days, j.start), j.hours, 45);
    END LOOP;
END
$$;

-- Kailash is already on leave. Harish, who has no jobs, is away too.
INSERT INTO operator_schedule (operator_id, kind, starts_at, ends_at, note)
SELECT pg_temp.demo_user('9000000039'), 'leave', pg_temp.demo_at(pg_temp.demo_today(), TIME '00:00'),
       pg_temp.demo_at(pg_temp.demo_today() + 3, TIME '00:00'), 'Sowing his own field';

-- ---------- The breakdown: Girdhari Lal's 10 acres of wheat, for 4 + 6 acres and one bill of ₹20,000 ----------
-- Not booked yet: staff book CH-01 live after its service, and CH-02 is free to finish the field.
WITH girdhari AS (
    INSERT INTO farmer (full_name, phone, village_id, preferred_language, created_at)
    SELECT 'Girdhari Lal Nayak', '7000001201', id, 'hi', pg_temp.demo_at(pg_temp.demo_today() - 30, TIME '11:00') FROM village WHERE name = 'Rau'
    RETURNING id, village_id, created_at
)
INSERT INTO field (farmer_id, village_id, label, area_acres, entered_area, entered_unit, created_at)
SELECT id, village_id, 'Wheat field', 10, 10, 'acre', created_at FROM girdhari;

-- ---------- Sprayers: only SPR-07 is out, three days late. Forty farmers want one ----------
-- 24 can collect now. Once SPR-07 is back, all 25 are in the store and 15 farmers wait.
DELETE FROM notification_outbox o USING tool_checkout tc, tool t
WHERE t.id = tc.tool_id AND tc.returned_at IS NULL AND t.kind = 'battery_sprayer' AND t.code <> 'SPR-07'
  AND o.dedupe_key LIKE format('tool-overdue:checkout:%s:%%', tc.id);
DELETE FROM tool_checkout tc USING tool t
WHERE t.id = tc.tool_id AND tc.returned_at IS NULL AND t.kind = 'battery_sprayer' AND t.code <> 'SPR-07';

SELECT pg_temp.story_book(farmer_id, NULL, 'small_tools', NULL, pg_temp.demo_today(), 2, 'queued',
                          pg_temp.demo_at(pg_temp.demo_today() - 1, TIME '09:00') + i * interval '7 minutes')
FROM (SELECT farmer_id, row_number() OVER (ORDER BY any_n) AS i FROM story_farmer
      WHERE village NOT IN ('Hatod', 'Sanwer', 'Rau') AND any_n > 100 ORDER BY any_n LIMIT 40) AS asking;

-- ---------- The last nine days and today, so the owner's "today" and "this week" have numbers ----------
-- Two jobs a day. One bill in four is unpaid and one in four is half paid. The seeds cover the days up to 15 December.
DO $$
DECLARE
    v_units constant integer[] := ARRAY[1, 3, 4, 6, 7, 8];   -- TR-02 is in a field now; TR-05's operator is on leave
    j record;
BEGIN
    FOR j IN
        SELECT i, pg_temp.demo_today() - 10 + (i + 1) / 2 AS day, v_units[1 + i % 6] AS unit, sf.farmer_id, sf.field_id, i % 3 = 0 AS drill
        FROM generate_series(1, 18) AS i
        JOIN (SELECT *, row_number() OVER (ORDER BY any_n) AS pick FROM story_farmer
              WHERE village NOT IN ('Hatod', 'Sanwer', 'Rau') AND any_n <= 100) sf ON sf.pick = i
        ORDER BY i
    LOOP
        CONTINUE WHEN j.day <= DATE '2026-12-15';
        PERFORM pg_temp.story_done(j.farmer_id, j.field_id, CASE WHEN j.drill AND j.unit <= 4 THEN 'seed_drill' ELSE 'tractor_rotavator' END,
                                   'TR-0' || j.unit, CASE WHEN j.drill AND j.unit <= 4 THEN 'SD-0' ELSE 'RV-0' END || j.unit,
                                   '90000000' || 29 + j.unit, pg_temp.demo_at(j.day, TIME '08:00') + j.i * interval '5 minutes',
                                   2 + (j.i % 4) * 0.5, (ARRAY[1, 0, 1, 0.5])[1 + j.i % 4]);
    END LOOP;
    -- Today, ending before now: one job billed and paid, and one agreed that is ready to bill.
    PERFORM pg_temp.story_done(farmer_id, field_id, 'tractor_rotavator', 'TR-03', 'RV-03', '9000000032', now() - interval '4 hours', 2.5, 1)
    FROM story_farmer WHERE village = 'Rau' AND n = 4;
    PERFORM pg_temp.story_done(farmer_id, field_id, 'seed_drill', 'TR-06', 'SD-01', '9000000035', now() - interval '3 hours', 2, NULL)
    FROM story_farmer WHERE village = 'Rau' AND n = 5;
END
$$;

-- ---------- Diesel the owner should ask about ----------
-- TR-08 took far more than its usual on its last four fills, and one job of TR-06 was filled twice with almost no work between.
UPDATE fuel_log SET litres = round(litres * 1.4, 1), amount = round(amount * 1.4, 2)
WHERE id IN (SELECT f.id FROM fuel_log f JOIN machine m ON m.id = f.machine_id WHERE m.code = 'TR-08' ORDER BY f.filled_at DESC, f.id DESC LIMIT 4);
INSERT INTO fuel_log (machine_id, job_card_id, litres, amount, engine_hours_at_fill, filled_at, filled_by)
SELECT f.machine_id, f.job_card_id, 15, 1417.50, f.engine_hours_at_fill, f.filled_at + interval '12 minutes', f.filled_by
FROM fuel_log f JOIN machine m ON m.id = f.machine_id
WHERE m.code = 'TR-06' AND f.job_card_id IS NOT NULL AND f.filled_at < now() - interval '1 day' ORDER BY f.filled_at DESC, f.id DESC LIMIT 1;

COMMIT;
