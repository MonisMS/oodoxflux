import "server-only";
import { countedCash, farmersWhoOwe, jobsToBill } from "../billing";
import { rows, sql, type Db } from "../db";
import { pendingMessages } from "../messages/pending";
import { indiaDay } from "@/shared/dates";
import { fromPaise, toPaise } from "@/shared/money";
import { LATE_START_MINUTES, type OfficeToday } from "@/shared/schemas/office";

const today = sql`(now() AT TIME ZONE 'Asia/Kolkata')::date`;

/** What waits for the office right now. Every number is counted from the same records the linked screen shows. */
export async function officeToday(db: Db): Promise<OfficeToday> {
  const [[row], messages, owing, unbilled] = await Promise.all([
    rows<Omit<OfficeToday, "messages" | "money" | "toBill">>(
    db,
    sql`SELECT
      (SELECT json_build_object('count', count(*), 'since', min(received_at)) FROM booking_request WHERE status = 'new') AS requests,
      (SELECT json_build_object('count', count(*), 'since', min(jc.farmer_disputed_at)) FROM job_card jc JOIN booking b ON b.id = jc.booking_id
        WHERE b.status <> 'cancelled' AND jc.farmer_disputed_at IS NOT NULL AND jc.farmer_confirmed_at IS NULL) AS disputes,
      (SELECT json_build_object('count', count(*), 'names', coalesce(json_agg(code ORDER BY code), '[]')) FROM machine WHERE status = 'under_repair') AS broken,
      (SELECT json_build_object('count', count(*), 'names', coalesce(json_agg(t.code ORDER BY tc.due_back_at), '[]')) FROM tool_checkout tc JOIN tool t ON t.id = tc.tool_id
        WHERE tc.returned_at IS NULL AND (tc.due_back_at AT TIME ZONE 'Asia/Kolkata')::date < ${today}) AS "lateTools",
      (SELECT json_build_object('count', count(*), 'names', coalesce(json_agg(due.code ORDER BY due.code), '[]')) FROM machine_service_due due
        JOIN machine m ON m.id = due.machine_id WHERE due.is_due AND m.status = 'available') AS service,
      (SELECT json_build_object('count', count(*), 'amount', coalesce(sum(amount), 0)::text, 'since', min(collected_at)) FROM field_cash fc WHERE handed_over_at IS NULL AND ${countedCash}) AS cash,
      (SELECT json_build_object('count', count(*), 'names', coalesce(json_agg(name ORDER BY name), '[]')) FROM spare_part_stock WHERE needs_reorder) AS parts,
      (SELECT json_build_object('count', count(*)) FROM booking b JOIN rental_service rs ON rs.id = b.rental_service_id WHERE b.status = 'queued' AND NOT rs.is_take_home) AS waiting,
      (SELECT json_build_object(
          'booked', count(DISTINCT b.id) FILTER (WHERE b.status = 'scheduled'),
          'working', count(DISTINCT b.id) FILTER (WHERE b.status = 'in_progress'),
          'done', count(DISTINCT b.id) FILTER (WHERE b.status = 'completed'),
          'late', count(DISTINCT b.id) FILTER (WHERE (b.status = 'in_progress' AND ms.ends_at < now())
            OR (b.status = 'scheduled' AND ms.starts_at + make_interval(mins => ms.travel_minutes::int + ${LATE_START_MINUTES}::int) < now())))
        FROM machine_schedule ms JOIN booking b ON b.id = ms.booking_id
        WHERE ms.kind = 'job' AND NOT ms.is_cancelled 
          -- Every job that touches today, like the table it opens. One that ends after midnight counts too.
          AND ms.starts_at < (${today}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata' AND ms.ends_at > ${today}::date::timestamp AT TIME ZONE 'Asia/Kolkata') AS jobs,
      (SELECT json_build_object('count', count(*)) FROM notification_outbox WHERE status = 'failed') AS "failedMessages",
      (SELECT json_build_object('count', count(*), 'seconds', percentile_cont(0.5) WITHIN GROUP (ORDER BY (details ->> 'waitedSeconds')::int))
        FROM audit_log WHERE action = 'booking.approved' AND at > now() - interval '7 days') AS speed`,
    ),
    // The messages screen leaves out the ones that no longer apply, so count the same list.
    pendingMessages(db),
    // The same lists as the bills screen, so both always say the same.
    farmersWhoOwe(db),
    jobsToBill(db),
  ]);
  const day = indiaDay(new Date());
  return {
    ...row!,
    messages: { count: messages.length },
    money: {
      owed: fromPaise(owing.reduce((sum, farmer) => sum + toPaise(farmer.due), BigInt(0))),
      farmers: owing.length,
      late: owing.filter((farmer) => farmer.overdueSince).length,
      missed: owing.filter((farmer) => farmer.promisedOn && farmer.promisedOn < day).length,
    },
    toBill: { count: unbilled.filter((job) => job.ready).length },
  };
}
