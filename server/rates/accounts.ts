import "server-only";
import { countedCash } from "../billing";
import { handOverCash } from "../billing/field-cash";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { audit } from "../scheduling/bookings";
import type { User } from "../auth/session";
import { indiaDay } from "@/shared/dates";
import type { AccountEntry, AccountPage, OperatorAccount, SettleInput } from "@/shared/schemas/accounts";
import { markPaid, payOperator } from "./pay";

// One account for each operator: the pay Dharti owes, less the farmers' cash the operator still holds.
// Nothing new is stored. The two sides are the payouts and the field cash the app already keeps, so they can never disagree with it.

const yesterday = () => indiaDay(Date.now() - 86_400_000);

/** Hours are rounded once and then multiplied, exactly as when they are paid. Today's work is not counted yet. */
const accounts = (only?: number) => sql`
  SELECT a.id, a.name, a.phone, a.wage::text, a.hours::float8 AS hours, a.pay::text, a.cash::text, (a.pay - a.cash)::text AS balance, a.working, a.first::text
  FROM (
    SELECT u.id, u.full_name AS name, u.phone, u.is_active, u.hourly_wage AS wage, coalesce(work.hours, 0) AS hours, coalesce(work.working, false) AS working, work.first,
           round(coalesce(work.hours, 0) * u.hourly_wage, 2) + coalesce(waiting.amount, 0) AS pay, coalesce(held.amount, 0)::numeric(12,2) AS cash
    FROM app_user u
    LEFT JOIN (
      SELECT operator_id, round((coalesce(sum(extract(epoch FROM ended_at - started_at)), 0) / 3600)::numeric, 1) AS hours, bool_or(ended_at IS NULL) AS working,
             min((started_at AT TIME ZONE 'Asia/Kolkata')::date) AS first
      FROM job_card WHERE payout_id IS NULL AND (started_at AT TIME ZONE 'Asia/Kolkata')::date <= ${yesterday()}::date GROUP BY operator_id
    ) work ON work.operator_id = u.id
    LEFT JOIN (SELECT operator_id, sum(amount) AS amount FROM operator_payout WHERE paid_at IS NULL GROUP BY operator_id) waiting ON waiting.operator_id = u.id
    LEFT JOIN (SELECT fc.collected_by, sum(fc.amount) AS amount FROM field_cash fc WHERE fc.handed_over_at IS NULL AND ${countedCash} GROUP BY fc.collected_by) held ON held.collected_by = u.id
    WHERE u.role = 'operator' ${only === undefined ? sql`` : sql`AND u.id = ${only}`}
  ) a
  WHERE ${only === undefined ? sql`a.is_active OR a.pay <> 0 OR a.cash <> 0` : sql`true`}
  ORDER BY a.pay - a.cash, a.name`;

type Row = OperatorAccount & { first: string | null };
const shown = (row: Row): OperatorAccount => {
  const { id, name, phone, wage, hours, pay, cash, balance, working } = row;
  return { id, name, phone, wage, hours, pay, cash, balance, working };
};

/** The operators who owe Dharti the most come first. */
export const operatorAccounts = async (db: Db): Promise<OperatorAccount[]> => (await rows<Row>(db, accounts())).map(shown);

async function readAccount(db: Db | Tx, id: number): Promise<Row> {
  const [account] = await rows<Row>(db, accounts(id));
  if (!account) throw new AppError(404, "NOT_FOUND", "Not found.");
  return account;
}

export async function accountPage(db: Db, id: number): Promise<AccountPage> {
  const [account, entries] = await Promise.all([
    readAccount(db, id),
    rows<AccountEntry>(
      db,
      sql`WITH cash AS (
            SELECT fc.id, fc.amount, fc.collected_at, fc.handed_over_at, f.full_name AS farmer
            FROM field_cash fc JOIN job_card jc ON jc.id = fc.job_card_id JOIN booking b ON b.id = jc.booking_id JOIN farmer f ON f.id = b.farmer_id
            WHERE fc.collected_by = ${id} AND ${countedCash}
          )
          SELECT e.key, to_json(e.at) #>> '{}' AS at, e.kind, e.amount::text, e.farmer, e.hours::float8 AS hours FROM (
            SELECT 'taken-' || id AS key, collected_at AS at, 'cashTaken' AS kind, amount, farmer, NULL::numeric AS hours FROM cash
            UNION ALL SELECT 'given-' || id, handed_over_at, 'cashGiven', amount, farmer, NULL FROM cash WHERE handed_over_at IS NOT NULL
            UNION ALL SELECT 'pay-' || id, paid_at, 'payGiven', amount, NULL, hours FROM operator_payout WHERE operator_id = ${id} AND paid_at IS NOT NULL
          ) e ORDER BY e.at DESC, e.key LIMIT 100`,
    ),
  ]);
  return { account: shown(account), entries };
}

/** Both sides at once: the pay is given and the farmers' cash is received, so only the difference changes hands. */
export async function settleAccount(tx: Tx, id: number, input: SettleInput, user: User): Promise<void> {
  await tx.execute(sql`SELECT 1 FROM app_user WHERE id = ${id} FOR UPDATE`);
  const held = await rows<{ id: number }>(tx, sql`SELECT fc.id FROM field_cash fc WHERE fc.collected_by = ${id} AND fc.handed_over_at IS NULL AND ${countedCash} ORDER BY fc.id FOR UPDATE`);
  const account = await readAccount(tx, id);
  if (account.working) throw new AppError(409, "STILL_WORKING", "A job from these days is not finished yet.");
  if (account.pay !== input.pay || account.cash !== input.cash) throw new AppError(409, "PAY_CHANGED", "The amounts have changed. Check them again.");
  if (Number(account.pay) === 0 && Number(account.cash) === 0) throw new AppError(409, "NOTHING_TO_SETTLE", "This account is already settled.");
  for (const payout of await rows<{ id: number }>(tx, sql`SELECT id FROM operator_payout WHERE operator_id = ${id} AND paid_at IS NULL ORDER BY id`)) await markPaid(tx, payout.id, user);
  if (account.hours > 0) {
    const [due] = await rows<{ amount: string }>(tx, sql`SELECT round(${account.hours}::numeric * ${account.wage}::numeric, 2)::text AS amount`);
    await payOperator(tx, { operatorId: id, from: account.first!, to: yesterday(), amount: due!.amount }, user);
  }
  for (const cash of held) await handOverCash(tx, cash.id, user);
  await audit(tx, user, "account.settled", "app_user", id, { pay: account.pay, cash: account.cash, balance: account.balance });
}
