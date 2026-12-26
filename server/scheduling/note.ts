import "server-only";
import { sql } from "../db";

/**
 * What staff wrote for whoever does the job. It is about the booking `b`, and stays with it when a breakdown moves the rest of
 * the field to a new booking. The farmer never sees it.
 */
export const BOOKING_NOTE = sql`(WITH RECURSIVE same_job AS (
    SELECT b.id
    UNION ALL SELECT e.continues_booking_id FROM booking e JOIN same_job ON e.id = same_job.id WHERE e.continues_booking_id IS NOT NULL
  ) SELECT a.details ->> 'note' FROM audit_log a JOIN same_job ON a.entity_id = same_job.id
    WHERE a.entity = 'booking' AND a.action = 'booking.note' ORDER BY a.id DESC LIMIT 1)`;
