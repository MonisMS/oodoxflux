import { requirePage } from "@/server/auth/session";
import { getDb, rows, sql } from "@/server/db";
import { fieldBreakdowns } from "@/server/scheduling/stop-job";
import { recentReplans } from "@/server/scheduling/replan";
import { fromIndia, indiaDay, indiaHour } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { FieldBreakdowns } from "./FieldBreakdowns";
import { RecentReplans } from "./RecentReplans";
import { ReplanScreen } from "./ReplanScreen";

export default async function ReplanPage({ searchParams }: PageProps<"/office/replan">) {
  await requirePage(OFFICE);
  const { machine } = await searchParams;
  const db = getDb();
  const [villages, machines, operators, recent, broken] = await Promise.all([
    rows<{ id: number; name: string; nameHi: string | null }>(db, sql`SELECT id, name, name_hi AS "nameHi" FROM village ORDER BY name`),
    rows<{ id: number; code: string; type: string }>(
      db,
      sql`SELECT m.id, m.code, t.name AS type FROM machine m JOIN machine_type t ON t.id = m.machine_type_id WHERE m.status <> 'retired' ORDER BY m.code`,
    ),
    rows<{ id: number; name: string }>(db, sql`SELECT id, full_name AS name FROM app_user WHERE role = 'operator' AND is_active ORDER BY full_name`),
    recentReplans(db),
    fieldBreakdowns(db),
  ]);
  // From now until this evening, or tomorrow evening when the day is nearly over.
  const now = new Date();
  const evening = fromIndia(indiaDay(now), indiaHour(now) < 18 ? 20 : 44);
  // "Move its later jobs" opens this page with the machine chosen.
  const known = machines.find((m) => String(m.id) === machine);
  const chosen = broken.find((b) => String(b.machineId) === machine) ?? (known && { machineId: known.id, note: "" });
  return (
    <ReplanScreen key={chosen?.machineId ?? 0} broken={chosen && { machineId: String(chosen.machineId), note: chosen.note }} villages={villages} machines={machines} operators={operators} from={forInput(now)} to={forInput(evening)}
      breakdowns={<FieldBreakdowns breakdowns={broken} />} recent={<RecentReplans replans={recent} />} />
  );
}

/** India time in the form a date-and-time input wants: 2026-06-25T14:30. */
const forInput = (at: Date) => `${indiaDay(at)}T${new Date(at.getTime() + 5.5 * 3_600_000).toISOString().slice(11, 16)}`;
