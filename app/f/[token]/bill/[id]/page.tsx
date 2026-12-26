import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BillSheet } from "@/components/BillSheet";
import { SavedCopy } from "@/components/SavedCopy";
import { billToPrint } from "@/server/billing";
import { upiAccount } from "@/server/billing/upi";
import { getDb } from "@/server/db";
import { readFarmerLink } from "@/server/farmers/link";

// The address is the key to this page, so it must not leak to search engines or other sites.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** The farmer's own bill to print or save, from their private link. */
export default async function FarmerBillPage({ params }: PageProps<"/f/[token]/bill/[id]">) {
  const { token, id } = await params;
  const db = getDb();
  const farmer = await readFarmerLink(db, token);
  const found = farmer && (await billToPrint(db, Number(id), farmer.id));
  if (!found) notFound();
  return (
    <>
      <div className="saved-only mx-auto max-w-3xl px-4 pt-4 print:hidden">
        <SavedCopy madeAt={new Date().getTime()} paths={[`/f/${token}/bill/${Number(id)}`]} />
      </div>
      <BillSheet {...found} upi={upiAccount()} back={`/f/${token}#bills`} own />
    </>
  );
}
