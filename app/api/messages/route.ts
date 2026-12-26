import { api } from "@/server/api";
import { getDb, rows, sql } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { currentReminders } from "@/server/messages/reminders";

export const GET = api(OFFICE, async () =>
  rows(getDb(), sql`
    SELECT o.id, o.to_phone AS phone, coalesce(r.body, o.body) AS body
    FROM notification_outbox o
    LEFT JOIN (${currentReminders}) r ON r.key = o.dedupe_key AND r.phone = o.to_phone
    WHERE o.status = 'queued' AND o.channel IN ('sms', 'whatsapp')
      AND (o.template_code NOT IN ('dues_reminder', 'tool_overdue') OR r.key IS NOT NULL)
    ORDER BY o.created_at DESC, o.id DESC`),
);
