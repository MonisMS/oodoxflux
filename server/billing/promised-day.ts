import "server-only";
import { sql } from "../db";

/** Kept in the audit log: the farmer said on which day they will pay, and staff took that back. */
export const [PROMISED, UNPROMISED] = ["payment.promised", "payment.promise_removed"];

/** The last thing each farmer said about paying. Join it to farmer_balance fb, then read promisedDay. */
export const joinPromise = sql`LEFT JOIN (
    SELECT DISTINCT ON (entity_id) entity_id, action, details FROM audit_log
    WHERE entity = 'farmer' AND action IN (${PROMISED}, ${UNPROMISED}) ORDER BY entity_id, id DESC
  ) promise ON promise.entity_id = fb.farmer_id`;

/** The promised day, or null. A promise is for the bills of that time: once those are paid, a later bill does not bring it back. */
export const promisedDay = sql`(CASE WHEN promise.action = ${PROMISED} AND fb.balance_due > 0
    AND fb.total_paid < least((promise.details ->> 'billed')::numeric, fb.total_billed) THEN promise.details ->> 'day' END)`;
