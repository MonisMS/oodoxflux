import "server-only";
import { rows, sql, type Tx } from "../db";
import { AppError } from "../errors";
import { addField, createFarmer } from "../farmers";
import { farmerPath } from "../farmers/link";
import { audit, createBooking, type Actor } from "../scheduling/bookings";
import type { DeskBooking, DeskResult } from "@/shared/schemas/desk";
import { logRequest } from "./index";

/** The farmer's own open request for this work, so a missed call or a message is answered by the booking and not left behind. */
async function openRequest(tx: Tx, phone: string, input: DeskBooking): Promise<number | null> {
  const [open] = await rows<{ id: number }>(
    tx,
    sql`SELECT br.id FROM booking_request br
        LEFT JOIN audit_log a ON a.entity = 'booking_request' AND a.entity_id = br.id AND a.action = 'request.from_link'
        WHERE br.caller_phone = ${phone} AND br.status IN ('new', 'called_back')
          -- A sarpanch's request is for the whole group, and is answered on the Groups screen.
          AND br.channel <> 'group'
          AND (br.rental_service_id IS NULL OR br.rental_service_id = ${input.serviceId})
          -- What they chose on their own page can be about another field.
          AND (a.id IS NULL OR (a.details ->> 'fieldId') IS NOT DISTINCT FROM ${input.fieldId === undefined ? null : String(input.fieldId)}::text)
        ORDER BY br.received_at, br.id LIMIT 1 FOR UPDATE OF br`,
  );
  return open?.id ?? null;
}

/** One step for staff: the farmer, the field, the request and the booking are saved together, or nothing is. */
export async function bookAtDesk(tx: Tx, input: DeskBooking, actor: Actor): Promise<DeskResult> {
  const { newFarmer, newField, channel, startedAgo, note, said, ...booking } = input;
  const farmerId = input.farmerId ?? (await createFarmer(tx, { ...newFarmer!, farmerGroupId: null, preferredLanguage: "hi" }, actor)).id;
  const [farmer] = await rows<{ phone: string; version: number }>(tx, sql`SELECT phone, link_version AS version FROM farmer WHERE id = ${farmerId}`);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "That farmer does not exist.", { farmerId: "Choose a farmer" });
  const fieldId = newField ? (await addField(tx, farmerId, newField, actor)).id : input.fieldId;
  const words = [said, note].filter(Boolean).join("\n") || undefined;
  const asked = input.requestId ?? (await openRequest(tx, farmer.phone, input));
  // The farmer's own words stay, and what staff heard or wrote now goes under them.
  if (asked && words) await tx.execute(sql`UPDATE booking_request SET note = concat_ws(E'\\n', note, ${words}::text) WHERE id = ${asked}`);
  const requestId =
    asked ??
    (await logRequest(tx, { channel, callerPhone: farmer.phone, rentalServiceId: input.serviceId, calledAt: new Date(Date.now() - startedAgo * 1000).toISOString(), note: words }, actor)).id;
  const saved = await createBooking(tx, { ...booking, farmerId, fieldId, requestId }, actor);
  if (note) await audit(tx, actor, "booking.note", "booking", saved.id, { note });
  const [waited] = await rows<{ seconds: number }>(
    tx,
    sql`SELECT greatest(extract(epoch FROM now() - received_at), 0)::int AS seconds FROM booking_request WHERE id = ${requestId}`,
  );
  const waitedSeconds = waited!.seconds;
  if (saved.status === "scheduled") await audit(tx, actor, "booking.approved", "booking", saved.id, { requestId, waitedSeconds });
  return { id: saved.id, status: saved.status, queuePosition: saved.queuePosition, farmerPage: farmerPath(farmerId, farmer.version), waitedSeconds };
}
