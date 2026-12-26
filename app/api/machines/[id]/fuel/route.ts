import { z } from "zod";
import { api, readBody, readId } from "@/server/api";
import { rows, sql, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { audit } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";
import { idSchema } from "@/shared/schemas/bookings";

const decimal = (places: number, max: number, error: string) =>
  z
    .union([z.string(), z.number()], { error })
    .transform(String)
    .pipe(z.string().trim().regex(new RegExp(`^\\d{1,7}(\\.\\d{1,${places}})?$`), { error }))
    .refine((value) => Number(value) > 0 && Number(value) <= max, { error });

const machineFuelSchema = z.object({
  litres: decimal(1, 500, "jobs.errors.litres"),
  amount: decimal(2, 99_999, "jobs.errors.amount"),
  hourMeter: z
    .union([z.string(), z.number()], { error: "jobs.errors.meter" })
    .transform(String)
    .pipe(z.string().trim().regex(/^\d{1,7}(\.\d)?$/, { error: "jobs.errors.meter" })),
  jobCardId: idSchema.nullable().optional(),
});

/** D10: Record a diesel fill against a machine (yard/pump fill or optional job card). */
export const POST = api<{ params: Promise<{ id: string }> }>(["operator", ...OFFICE], async ({ request, user, context }) => {
  const machineId = await readId(context.params);
  const input = await readBody(request, machineFuelSchema);
  return withTransaction(async (tx) => {
    const [machine] = await rows<{ id: number; hasEngine: boolean; engineHours: string }>(
      tx,
      sql`SELECT m.id, mt.has_engine AS "hasEngine", m.engine_hours::text AS "engineHours"
          FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id
          WHERE m.id = ${machineId} AND m.status <> 'retired' FOR UPDATE OF m`,
    );
    if (!machine) throw new AppError(404, "NOT_FOUND", "That machine does not exist.");
    if (!machine.hasEngine) throw new AppError(409, "NO_ENGINE", "This machine has no engine.");
    if (input.jobCardId) {
      const [jc] = await rows<{ machineId: number; operatorId: number }>(
        tx,
        sql`SELECT machine_id AS "machineId", operator_id AS "operatorId" FROM job_card WHERE id = ${input.jobCardId}`,
      );
      if (!jc || jc.machineId !== machineId || (user.role === "operator" && jc.operatorId !== user.id)) {
        throw new AppError(404, "NOT_FOUND", "That job does not exist for this machine.");
      }
    }
    const [saved] = await rows<{ id: number }>(
      tx,
      sql`INSERT INTO fuel_log (machine_id, job_card_id, litres, amount, engine_hours_at_fill, filled_by)
          VALUES (${machineId}, ${input.jobCardId ?? null}, ${input.litres}::numeric, ${input.amount}::numeric, ${input.hourMeter}::numeric, ${user.id})
          RETURNING id`,
    );
    await audit(tx, user, "fuel.logged", "machine", machineId, { fuelLogId: saved!.id, jobCardId: input.jobCardId ?? null, litres: input.litres, amount: input.amount, hourMeter: input.hourMeter });
    return { id: saved!.id };
  });
});
