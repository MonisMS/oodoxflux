/** A booked job counts as late when work has not begun this long after its time. */
export const LATE_START_MINUTES = 15;

type Count = { count: number };
/** Names of the machines, tools or parts, so staff know before they open the screen. */
type Named = Count & { names: string[] };
type Since = Count & { since: string | null };

export type OfficeToday = {
  requests: Since;
  disputes: Since;
  broken: Named;
  lateTools: Named;
  service: Named;
  cash: Since & { amount: string };
  parts: Named;
  messages: Count;
  /** Farmers in the queue for a machine. */
  waiting: Count;
  /** From asking to getting a time, for the bookings approved in the last 7 days: the middle one. */
  speed: Count & { seconds: number | null };
  /** late: past their end and not finished, or past their start and not begun. */
  jobs: { booked: number; working: number; done: number; late: number };
  /** What farmers owe. late: whose bill is past its date. missed: who promised a day and did not pay. */
  money: { owed: string; farmers: number; late: number; missed: number };
  /** Finished jobs the farmer agreed to that have no bill yet. */
  toBill: Count;
  failedMessages: Count;
};
