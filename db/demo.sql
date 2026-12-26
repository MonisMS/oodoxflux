-- Extra fixtures for demo:reset only. Keep the shared booking test fixtures intact.
BEGIN;
SET LOCAL TIME ZONE 'Asia/Kolkata';

INSERT INTO field (farmer_id, village_id, label, area_acres, entered_area, entered_unit)
SELECT id, village_id, 'Wheat field', 10, 10, 'acre'
FROM farmer WHERE phone = '7000000002';

-- Use tomorrow's existing bookings so both rainfall readings are visible on the board.
WITH villages AS (
  SELECT DISTINCT f.village_id
  FROM booking b JOIN field f ON f.id = b.field_id
  WHERE b.status = 'scheduled' AND b.preferred_date = current_date + 1
  ORDER BY f.village_id LIMIT 2
)
INSERT INTO rainfall (village_id, rained_on, mm, entered_by)
SELECT v.village_id, current_date,
       CASE WHEN row_number() OVER (ORDER BY v.village_id) = 1 THEN 68 ELSE 110 END, u.id
FROM villages v CROSS JOIN app_user u WHERE u.phone = '9000000021';

-- The base seed already puts one driver on leave.
INSERT INTO operator_schedule (operator_id, kind, starts_at, ends_at, note)
SELECT u.id, 'leave', current_date, current_date + 3, 'Sowing at home'
FROM app_user u
WHERE u.role = 'operator' AND u.is_active
  AND NOT EXISTS (SELECT 1 FROM operator_schedule s WHERE s.operator_id = u.id
    AND NOT s.is_cancelled AND s.starts_at < current_date + 3 AND s.ends_at > current_date)
ORDER BY u.id LIMIT 1;

DO $$
BEGIN
  IF (SELECT count(*) FROM app_user WHERE role = 'operator' AND is_active) <> 10
    OR EXISTS (
      SELECT 1 FROM (VALUES ('tractor', 8), ('seed_drill', 5), ('combine_harvester', 2), ('straw_reaper', 2)) expected(code, n)
      WHERE expected.n <> (SELECT count(*) FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id
        WHERE mt.code = expected.code AND m.status <> 'retired')
    )
    OR (SELECT count(*) FROM rainfall WHERE rained_on = current_date) <> 2
    OR (SELECT count(*) FROM operator_schedule WHERE kind = 'leave' AND NOT is_cancelled
          AND starts_at <= now() AND ends_at > now()) <> 2
    OR NOT EXISTS (SELECT 1 FROM farmer_balance WHERE balance_due > 0 AND total_paid = 0)
    OR NOT EXISTS (SELECT 1 FROM farmer_balance WHERE balance_due > 0 AND total_paid > 0)
    OR NOT EXISTS (SELECT 1 FROM tool_checkout c JOIN tool t ON t.id = c.tool_id
      WHERE t.kind = 'battery_sprayer' AND c.returned_at IS NULL AND c.due_back_at < now())
  THEN
    RAISE EXCEPTION 'Demo fixtures incomplete. Check the fleet, rain, leave, outstanding balances and overdue sprayers.';
  END IF;
END $$;
COMMIT;
