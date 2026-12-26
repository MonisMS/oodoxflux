import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BillSheet } from "@/components/BillSheet";
import { requirePage } from "@/server/auth/session";
import { billToPrint } from "@/server/billing";
import { upiAccount } from "@/server/billing/upi";
import { getDb } from "@/server/db";
import { OFFICE } from "@/shared/roles";

export const metadata: Metadata = { title: "Bill" };

/** A bill to print from the office. Outside the office frame, so the paper has no menu on it. */
export default async function PrintBillPage({ params }: PageProps<"/bill/[id]">) {
  await requirePage(OFFICE);
  const found = await billToPrint(getDb(), Number((await params).id));
  if (!found) notFound();
  return <BillSheet {...found} upi={upiAccount()} back={`/office/khata/${found.farmer.id}`} />;
}
