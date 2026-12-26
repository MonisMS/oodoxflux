import "server-only";
import { rows, sql, withTransaction } from "../db";

const today = sql`(now() AT TIME ZONE 'Asia/Kolkata')::date`;

// Resolve balances and open checkouts in the same statement that queues reminders.
// The outbox also uses this list to hide reminders after payment or return.
export const currentReminders = sql`
  SELECT f.phone, f.preferred_language AS language, 'dues_reminder' AS code,
         concat('dues-reminder:farmer:', f.id, ':', ${today}) AS key,
         replace(replace(mt.body, '{farmer_name}', f.full_name), '{balance}', trim_scale(b.balance_due)::text) AS body
  FROM farmer_balance b JOIN farmer f ON f.id = b.farmer_id
  JOIN message_template mt ON mt.code = 'dues_reminder' AND mt.language = f.preferred_language
  WHERE b.balance_due > 0
  UNION ALL
  SELECT f.phone, f.preferred_language, 'tool_overdue',
         concat('tool-overdue:checkout:', c.id, ':', ${today}),
         replace(replace(replace(replace(mt.body, '{farmer_name}', f.full_name),
           '{tool_name}', t.code), '{due_date}', to_char(c.due_back_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY')),
           '{daily_rate}', trim_scale(c.daily_rate)::text)
  FROM tool_checkout c JOIN tool t ON t.id = c.tool_id JOIN farmer f ON f.id = c.farmer_id
  JOIN message_template mt ON mt.code = 'tool_overdue' AND mt.language = f.preferred_language
  WHERE c.returned_at IS NULL AND (c.due_back_at AT TIME ZONE 'Asia/Kolkata')::date < ${today}
`;

export function queueReminders() {
  return withTransaction(async (tx) => {
    const [result] = await rows<{ queued: number }>(tx, sql`
      WITH inserted AS (
        INSERT INTO notification_outbox (channel, to_phone, template_code, language, body, dedupe_key)
        SELECT 'whatsapp', phone, code, language, body, key FROM (${currentReminders}) reminders
        ORDER BY key ON CONFLICT (dedupe_key) DO NOTHING RETURNING id
      )
      SELECT count(*)::int AS queued FROM inserted
    `);
    return result;
  });
}
