import { z } from "zod";
import { api, readQuery } from "@/server/api";
import { getDb, rows, sql } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { pendingMessages } from "@/server/messages/pending";

const querySchema = z.object({
  status: z.enum(["queued", "sent", "failed"]).default("queued"),
});

export const GET = api(OFFICE, async ({ request }) => {
  const url = new URL(request.url);
  const { status } = url.search ? readQuery(request, querySchema) : { status: "queued" as const };
  if (status === "queued") return pendingMessages(getDb());
  return rows(
    getDb(),
    sql`SELECT o.id, o.to_phone AS phone, o.body, o.body AS sms, o.template_code AS template,
               CASE WHEN o.template_code IN ('breakdown_alert','mechanic_alert')
                 THEN (SELECT mechanic_name FROM app_settings LIMIT 1)
                 ELSE f.full_name END AS "recipientName", f.id AS "farmerId", to_json(o.sent_at) #>> '{}' AS at,
               o.template_code IN ('breakdown_alert','mechanic_alert') AS urgent
        FROM notification_outbox o
        LEFT JOIN farmer f ON f.phone = o.to_phone
        WHERE o.status = ${status}::outbox_status AND o.channel IN ('sms', 'whatsapp')
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 50`,
  );
});
