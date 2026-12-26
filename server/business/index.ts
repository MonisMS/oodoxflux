import "server-only";
import { rows, sql, type Db } from "../db";
import { indiaDay } from "@/shared/dates";
import type { BusinessReport, MachineMoney, Period } from "@/shared/schemas/business";

// Income is what was billed, on the day the work was done. Money received is a different number: farmers often pay months later.
// A deposit is never income. Costs of one machine are on that machine; pay and shared costs are on their own lines.

/** From the first day of the period to today, on India days. A week starts on Monday. */
export async function range(db: Db, period: Period): Promise<{ from: string; to: string; season: string | null }> {
  const to = indiaDay(new Date());
  if (period === "today") return { from: to, to, season: null };
  if (period === "week") {
    const weekday = (new Date(`${to}T00:00:00Z`).getUTCDay() + 6) % 7;
    return { from: new Date(Date.parse(`${to}T00:00:00Z`) - weekday * 86_400_000).toISOString().slice(0, 10), to, season: null };
  }
  const [season] = await rows<{ name: string; from: string }>(
    db,
    sql`SELECT name, starts_on::text AS from FROM season WHERE starts_on <= ${to}::date ORDER BY starts_on DESC LIMIT 1`,
  );
  return { from: season?.from ?? `${to.slice(0, 4)}-01-01`, to, season: season?.name ?? null };
}

/** Rupees added in paise, so nothing is lost to decimals. */
const add = (amounts: string[]) => (amounts.reduce((sum, amount) => sum + Math.round(Number(amount) * 100), 0) / 100).toFixed(2);

export async function businessReport(db: Db, period: Period): Promise<BusinessReport> {
  const { from, to, season } = await range(db, period);
  const within = (at: ReturnType<typeof sql>) => sql`(${at} AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${from}::date AND ${to}::date`;
  const machines = await rows<MachineMoney>(
    db,
    sql`SELECT p.code, mt.name AS type, m.status, NOT mt.has_engine AS pulled, p.income::text, p.diesel_cost::text AS diesel, p.repair_cost::text AS repairs,
               p.other_cost::text AS other, p.profit::text AS left, greatest(p.hours_worked, p.booked_hours)::float8 AS hours, p.jobs,
               (SELECT count(DISTINCT (ms.starts_at AT TIME ZONE 'Asia/Kolkata')::date)::int FROM machine_schedule ms
                WHERE ms.machine_id = m.id AND ms.kind = 'job' AND NOT ms.is_cancelled AND ${within(sql`ms.starts_at`)}) AS "daysWorked"
        FROM machine_profit_between(${from}::date, ${to}::date) p JOIN machine m ON m.id = p.machine_id JOIN machine_type mt ON mt.id = m.machine_type_id
        WHERE m.status <> 'retired' OR p.income <> 0 OR p.profit <> 0
        ORDER BY p.income DESC, p.booked_hours DESC, p.code`,
  );
  const [money] = await rows<{ tools: string; other: string; received: string; pay: string; shared: string }>(
    db,
    sql`SELECT (SELECT coalesce(sum(il.amount), 0) FROM invoice_line il JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void
                JOIN tool_checkout tc ON tc.id = il.tool_checkout_id WHERE ${within(sql`tc.returned_at`)})::text AS tools,
               (SELECT coalesce(sum(il.amount), 0) FROM invoice_line il JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void
                WHERE il.tool_checkout_id IS NULL AND il.job_card_id IS NULL AND i.issued_on BETWEEN ${from}::date AND ${to}::date)::text AS other,
               (SELECT coalesce(sum(amount), 0) FROM payment WHERE cancelled_at IS NULL AND ${within(sql`received_at`)})::text AS received,
               (SELECT coalesce(sum(amount), 0) FROM operator_payout WHERE ${within(sql`paid_at`)})::text AS pay,
               (SELECT coalesce(sum(amount), 0) FROM expense WHERE machine_id IS NULL AND spent_on BETWEEN ${from}::date AND ${to}::date)::text AS shared`,
  );
  const villages = await rows<BusinessReport["owed"]["villages"][number]>(
    db,
    sql`SELECT d.village_name AS name, v.name_hi AS "nameHi", d.farmers_owing::int AS farmers, d.amount_owed::text AS amount
        FROM dues_by_village d JOIN village v ON v.id = d.village_id WHERE d.amount_owed > 0 ORDER BY d.amount_owed DESC, d.village_name`,
  );
  const machineIncome = add(machines.map((machine) => machine.income));
  const machineCost = add(machines.flatMap((machine) => [machine.diesel, machine.repairs, machine.other]));
  const income = add([machineIncome, money!.tools, money!.other]);
  const cost = add([machineCost, money!.pay, money!.shared]);
  return {
    period, from, to, season,
    days: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1,
    income, machineIncome, toolIncome: money!.tools, otherIncome: money!.other,
    cost, machineCost, operatorPay: money!.pay, otherCost: money!.shared,
    left: add([income, `-${cost}`]), received: money!.received,
    machines,
    owed: { total: add(villages.map((village) => village.amount)), farmers: villages.reduce((sum, village) => sum + village.farmers, 0), villages },
  };
}
