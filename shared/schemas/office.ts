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
  jobs: { booked: number; working: number; done: number };
};
