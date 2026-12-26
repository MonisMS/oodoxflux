import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logo } from "@/components/Logo";
import { LanguageToggle } from "@/components/LanguageToggle";
import { SavedCopy } from "@/components/SavedCopy";
import { upiAccount } from "@/server/billing/upi";
import { getDb } from "@/server/db";
import { readFarmerLink } from "@/server/farmers/link";
import { getFarmerPortalData } from "@/server/farmers/portal";
import { jobsToAnswer } from "@/server/jobs/for-farmer";
import { askOptions } from "@/server/requests/from-link";
import { newTimesFor } from "@/server/scheduling/replan";
import { AskForMachine } from "./AskForMachine";
import { CheckJobs } from "./CheckJobs";
import { FarmerPortalContent } from "./FarmerPortalContent";
import { NewTimes } from "./NewTimes";
import { ReadAloud } from "./ReadAloud";

// The address is the key to this page, so it must not leak to search engines or other sites.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

const BILLS_TO_SAVE = 3;

/** A farmer's private page, opened from a message. Show only rows that belong to farmer.id. */
export default async function FarmerLinkPage({ params }: PageProps<"/f/[token]">) {
  const { token } = await params;
  const db = getDb();
  const farmer = await readFarmerLink(db, token);
  if (!farmer) notFound();
  const [times, portalData, jobs, options] = await Promise.all([
    newTimesFor(db, farmer.id),
    getFarmerPortalData(db, farmer.id),
    jobsToAnswer(db, farmer.id, token),
    askOptions(db, farmer.id),
  ]);
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <div className="flex items-center justify-between gap-3">
        <Logo/>
        <LanguageToggle />
      </div>
      <h1 className="text-2xl font-bold">{farmer.fullName}</h1>
      <SavedCopy madeAt={new Date().getTime()} paths={[`/f/${token}`, ...portalData.invoices.slice(0, BILLS_TO_SAVE).map((bill) => `/f/${token}/bill/${bill.id}`)]} />
      <ReadAloud name={farmer.fullName} data={portalData} newTimes={times.filter((time) => time.answer === "waiting").length} toAnswer={jobs.filter((job) => !job.disputed).length} />
      <NewTimes token={token} times={times} />
      <CheckJobs token={token} jobs={jobs} />
      <AskForMachine token={token} options={options} />
      <FarmerPortalContent data={portalData} token={token} farmerId={farmer.id} upi={upiAccount()} />
    </main>
  );
}
