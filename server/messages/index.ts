import "server-only";
import { rows, sql, type Tx } from "../db";
import { farmerLink } from "../farmers/link";

/**
 * Saves a message to a farmer in their language. Staff then send it from the Messages list with the WhatsApp button.
 * The same `key` is saved only once, so calling twice is safe. `{farmer_name}` and `{link}` are filled in here.
 */
export async function queueMessage(
  tx: Tx,
  message: { farmerId: number; template: string; key: string; values: (language: "hi" | "en") => Record<string, string> },
): Promise<boolean> {
  const [target] = await rows<{ full_name: string; phone: string; language: "hi" | "en"; link_version: number; body: string }>(
    tx,
    sql`SELECT f.full_name, f.phone, f.preferred_language AS language, f.link_version, t.body
        FROM farmer f JOIN message_template t ON t.code = ${message.template} AND t.language = f.preferred_language
        WHERE f.id = ${message.farmerId}`,
  );
  if (!target) throw new Error(`No farmer ${message.farmerId} or no message template ${message.template}`);
  const values: Record<string, string> = {
    farmer_name: target.full_name,
    link: farmerLink(message.farmerId, target.link_version),
    ...message.values(target.language),
  };
  const body = target.body.replace(/\{([a-z_]+)\}/g, (whole, name: string) => values[name] ?? whole);
  const saved = await rows(
    tx,
    sql`INSERT INTO notification_outbox (channel, to_phone, template_code, language, body, dedupe_key)
        VALUES ('whatsapp', ${target.phone}, ${message.template}, ${target.language}, ${body}, ${message.key})
        ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
  );
  return saved.length > 0;
}
