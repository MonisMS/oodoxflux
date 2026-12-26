import { z } from "zod";

/** Both sums on the screen come back, so nobody settles an amount they did not see. */
export const settleSchema = z.object({ pay: z.string().max(20), cash: z.string().max(20) });
export type SettleInput = z.infer<typeof settleSchema>;

/** One operator's account with Dharti. */
export type OperatorAccount = {
  id: number; name: string; phone: string;
  wage: string;
  /** Hours worked up to yesterday that no payout covers yet. */
  hours: number;
  /** Dharti owes this for work: those hours, and payouts not handed over yet. */
  pay: string;
  /** The operator still holds this cash from farmers. */
  cash: string;
  /** pay minus cash. Below zero the operator owes Dharti. */
  balance: string;
  /** A job from before today is still running, so the hours are not final. */
  working: boolean;
};
export type AccountEntry = { key: string; at: string; kind: "cashTaken" | "cashGiven" | "payGiven"; amount: string; farmer: string | null; hours: number | null };
export type AccountPage = { account: OperatorAccount; entries: AccountEntry[] };
