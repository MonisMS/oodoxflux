import { z } from "zod";

export const FLOWS = ["requests", "money", "payments", "machines"] as const;
export type FlowTab = (typeof FLOWS)[number];
export const FLOW_PERIODS = ["today", "week", "season"] as const;

const id = z.coerce.number().int().positive().max(2_000_000_000).optional().catch(undefined);
const day = z.iso.date().optional().catch(undefined);
/** Anything unknown in the address is left out, so an old link still opens. With both days, the period is not used. */
export const flowFilterSchema = z.object({
  period: z.enum(FLOW_PERIODS).catch("season"),
  from: day, to: day, village: id, service: id, type: id,
  /** One part of the chart: a box ("queued") or a band ("call>booked"). Its list is sent instead of the chart. */
  part: z.string().max(60).optional().catch(undefined),
});
export type FlowFilter = z.infer<typeof flowFilterSchema>;

/** One thing behind a part: a request, a bill, a cost or a machine. */
export type FlowItem = {
  title: string; village: string | null; villageHi: string | null; service: string | null; serviceHi: string | null;
  note: string | null; day: string | null; value: number; href: string | null;
  /** To call the farmer. Null for machines and costs. */
  phone: string | null;
};
/** Requests that someone still has to do something about. Their lists start with the one that has waited longest. */
export const WAITING = ["open", "new", "called_back", "queued", "scheduled", "working", "check", "disputed", "to_bill"];
export const isWaiting = (tab: FlowTab, part: string) => tab === "requests" && WAITING.includes(part.split(">").at(-1)!);
type Part = { value: number; count: number; top: FlowItem[] };
/** Names come from the database for services and machines. The others are words in locales, under flow.nodes. */
export type FlowNode = Part & { id: string; column: number; name: string | null; nameHi: string | null };
export type FlowLink = Part & { from: string; to: string };
/** Amounts are in paise, machine time in minutes, and requests are counted. */
export type Flow = {
  from: string; to: string; total: number; nodes: FlowNode[]; links: FlowLink[];
  /** Payments: money that is late on bills made before these days, so not in the chart. */
  older: { value: number; farmers: number } | null;
  /** Machines: the codes of those that did no work in these days. */
  unused: string[];
};
export type FlowList = { count: number; items: FlowItem[] };
