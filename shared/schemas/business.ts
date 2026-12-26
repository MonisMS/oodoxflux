import { z } from "zod";

export const PERIODS = ["today", "week", "season"] as const;
export type Period = (typeof PERIODS)[number];
/** Anything unknown in the address shows the season. */
export const periodSchema = z.enum(PERIODS).catch("season");
export const shareSchema = z.object({ days: z.coerce.number({ error: "business.errors.days" }).int().min(1, { error: "business.errors.days" }).max(90, { error: "business.errors.days" }) });

export type MachineMoney = {
  code: string; type: string; status: "available" | "under_repair" | "retired";
  /** A rotavator or drill works behind a tractor, and its income is counted there, once. */
  pulled: boolean;
  income: string; diesel: string; repairs: string; other: string; left: string;
  daysWorked: number; hours: number; jobs: number;
};
/** Nothing here names a farmer: the same numbers are shown on a shared link. */
export type BusinessReport = {
  period: Period; from: string; to: string; days: number; season: string | null;
  income: string; machineIncome: string; toolIncome: string; otherIncome: string;
  cost: string; machineCost: string; operatorPay: string; otherCost: string;
  left: string; received: string;
  machines: MachineMoney[];
  owed: { total: string; farmers: number; villages: { name: string; nameHi: string | null; farmers: number; amount: string }[] };
};
export type Share = { token: string; url: string; createdAt: string; expiresAt: string };
