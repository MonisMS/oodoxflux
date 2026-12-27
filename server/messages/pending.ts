import "server-only";
import { rows, sql, type Db } from "../db";
import { farmerLink } from "../farmers/link";
import { shortTexts, type SmsSource } from "./sms";

type Pending = {
  phone: string;
  reminder: boolean;
  version: number | null;
  recipientName: string | null;
  urgent: boolean;
} & SmsSource;

// Older SMS fixtures and current WhatsApp messages use different keys for the same booking.
// Rank all notifications, including sent ones, before selecting the pending rows.
export async function pendingMessages(db: Db, id?: number) {
  const messages = await rows<Pending>(db, sql`
    WITH sources AS (
      SELECT o.*, CASE
        WHEN o.template_code IN ('booking_queued', 'booking_confirmed', 'new_time', 'back_in_queue')
          THEN substring(o.dedupe_key FROM '^(?:booking_queued:|booking_confirmed:|booking-confirmed:booking:|replan:[0-9]+:)([0-9]+)')::bigint
        WHEN o.template_code = 'breakdown_delay'
          THEN substring(o.dedupe_key FROM '^breakdown_delay:[0-9]+:([0-9]+)$')::bigint
        WHEN o.template_code IN ('job_continues', 'job_waits') THEN continuation.id
      END AS booking_id
      FROM notification_outbox o
      LEFT JOIN job_card jc ON o.dedupe_key = 'job_stopped:' || jc.id
      LEFT JOIN booking continuation ON continuation.continues_booking_id = jc.booking_id
    ), latest AS (
      SELECT sources.*, max(id) OVER (PARTITION BY booking_id) AS latest_id FROM sources
    )
    SELECT o.id, o.to_phone AS phone, o.body, f.id AS "farmerId", f.link_version AS version,
           o.template_code IN ('dues_reminder','tool_overdue') AS reminder, o.template_code AS template, o.language,
           o.booking_id AS "bookingId", i.id AS "invoiceId", tc.id AS "checkoutId",
           CASE WHEN o.template_code IN ('breakdown_alert','mechanic_alert') THEN (SELECT mechanic_name FROM app_settings LIMIT 1) ELSE f.full_name END AS "recipientName",
           o.template_code IN ('breakdown_alert','mechanic_alert') AS urgent
    FROM latest o
    LEFT JOIN booking b ON b.id = o.booking_id
    LEFT JOIN invoice i ON o.dedupe_key = 'bill_ready:' || i.id
    LEFT JOIN tool_checkout tc ON tc.id = substring(o.dedupe_key FROM '^tool-overdue:checkout:([0-9]+):')::bigint
    LEFT JOIN farmer f ON f.phone = o.to_phone
    WHERE o.status = 'queued' AND o.channel IN ('sms', 'whatsapp')
      ${id === undefined ? sql`` : sql`AND o.id = ${id}`}
      AND CASE
        WHEN o.template_code = 'booking_confirmed' THEN
          o.id = o.latest_id AND b.status = 'scheduled' AND b.farmer_id = f.id AND EXISTS (
            SELECT 1 FROM operator_schedule os WHERE os.booking_id = b.id AND NOT os.is_cancelled
            AND (o.dedupe_key = 'booking_confirmed:' || b.id || ':slot:' || os.id
              OR o.dedupe_key = 'booking-confirmed:booking:' || b.id
              OR EXISTS (
                SELECT 1 FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled
                  AND o.dedupe_key = 'booking_confirmed:' || b.id || ':' ||
                    to_char((ms.starts_at + make_interval(mins => ms.travel_minutes::int)) AT TIME ZONE 'UTC',
                            'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') || ':' || os.operator_id))
          )
        WHEN o.template_code IN ('new_time','job_continues')
          THEN o.id = o.latest_id AND b.status = 'scheduled' AND b.farmer_id = f.id
        WHEN o.template_code = 'breakdown_delay'
          THEN o.id = o.latest_id AND b.status = 'scheduled' AND b.farmer_id = f.id
        WHEN o.template_code IN ('booking_queued','back_in_queue','job_waits')
          THEN o.id = o.latest_id AND b.status = 'queued' AND b.farmer_id = f.id
        WHEN o.template_code = 'bill_ready' THEN NOT i.is_void AND i.farmer_id = f.id
        WHEN o.template_code = 'tool_overdue' THEN tc.returned_at IS NULL AND tc.farmer_id = f.id
        WHEN o.template_code = 'dues_reminder' THEN EXISTS (
          SELECT 1 FROM farmer_balance fb WHERE fb.farmer_id = f.id AND fb.balance_due > 0
            AND starts_with(o.dedupe_key, 'dues-reminder:farmer:' || f.id || ':'))
        WHEN o.template_code IN ('breakdown_alert','mechanic_alert') THEN EXISTS (
          SELECT 1 FROM app_settings WHERE mechanic_phone = o.to_phone)
        ELSE true
      END
    ORDER BY (o.template_code IN ('breakdown_alert','mechanic_alert')) DESC, o.created_at DESC, o.id DESC
  `);
  const sms = await shortTexts(db, messages);
  return messages.flatMap(({ id, phone, body, farmerId, version, reminder, template, recipientName, urgent }) => {
    const isMechanicAlert = template === "breakdown_alert" || template === "mechanic_alert";
    // Reject a revoked link even if the old number has been assigned to someone else.
    if (!isMechanicAlert && body.includes("/f/")) {
      if (!farmerId || !version || !body.includes(farmerLink(farmerId, version))) return [];
    } else if (!isMechanicAlert && reminder && farmerId && version) {
      body += " " + farmerLink(farmerId, version);
    }
    return [{ id, phone, body, sms: sms.get(id)!, template, farmerId, recipientName, urgent }];
  });
}
