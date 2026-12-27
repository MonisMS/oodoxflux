import "server-only";
import { sql } from "../db";

/**
 * How many jobs of one kind of work can run at the same moment, for a query on rental_service. A seed drill needs a
 * tractor too, so the scarcer of the two counts, and so do the operators. Null for take-home tools.
 */
export const fleetSize = sql`least(
  (SELECT min((SELECT count(*) FROM machine m WHERE m.machine_type_id = need.machine_type_id AND m.status NOT IN ('retired', 'under_repair')) / need.quantity)
   FROM service_requirement need WHERE need.rental_service_id = rental_service.id),
  CASE WHEN rental_service.needs_operator THEN (SELECT count(*) FROM app_user u WHERE u.role = 'operator' AND u.is_active) END)::int`;

/** How many tools of each kind can be lent, as {"water_pump": 14}. */
export const toolCounts = sql`(SELECT coalesce(jsonb_object_agg(kind, n), '{}') FROM
  (SELECT kind, count(*)::int AS n FROM tool WHERE is_active AND condition IN ('good', 'worn') GROUP BY kind) each_kind)`;
