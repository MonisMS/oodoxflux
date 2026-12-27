import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/kit";
import { OfficePhone } from "@/components/CallOffice";
import { Logo } from "@/components/Logo";
import { DemoBack } from "@/components/DemoBack";
import { LanguageToggle } from "@/components/LanguageToggle";
import { SavedCopy } from "@/components/SavedCopy";
import { collectOnline, onlinePay } from "@/server/billing/online";
import { upiAccount } from "@/server/billing/upi";
import { getDb } from "@/server/db";
import { readFarmerLink } from "@/server/farmers/link";
import { getFarmerPortalData } from "@/server/farmers/portal";
import { jobsToAnswer } from "@/server/jobs/for-farmer";
import { canListen } from "@/server/requests/listen";
import { demoLoginOn } from "@/server/auth/demo";
import { askOptions } from "@/server/requests/from-link";
import { newTimesFor } from "@/server/scheduling/replan";
import { indiaDay } from "@/shared/dates";
import { AskForMachine } from "./AskForMachine";
import { CheckJobs } from "./CheckJobs";
import { FarmerName } from "./FarmerName";
import { FarmerPortalContent } from "./FarmerPortalContent";
import { NewTimes } from "./NewTimes";
import { ReadAloud } from "./ReadAloud";
import { Village } from "./Village";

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
  await collectOnline(farmer.id);
  const [times, portalData, jobs, options] = await Promise.all([
    newTimesFor(db, farmer.id),
    getFarmerPortalData(db, farmer.id),
    jobsToAnswer(db, farmer.id, token),
    askOptions(db, farmer.id),
  ]);
  const today = indiaDay(new Date());
  // With work under way, the farmer opens this page to see it, so asking for more steps back on a phone.
  const busy = portalData.asks.some((ask) => ask.status !== "declined") || portalData.bookings.some((booking) => ["queued", "scheduled", "in_progress"].includes(booking.status));
  return (
    <OfficePhone value={process.env.OFFICE_PHONE?.trim() || null}>
    <div className="overflow-x-clip">
      <header className="bar py-2.5">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 lg:max-w-6xl">
          <Logo />
          <div className="flex shrink-0 items-center whitespace-nowrap">
            {demoLoginOn() && <DemoBack />}
            <LanguageToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-xl gap-6 px-4 pt-6 pb-16 [--side:max(1rem,calc(50vw-17rem))] [--top:1.5rem] lg:max-w-6xl lg:[--side:max(1rem,calc(50vw-35rem))]">
        <PageHeader title={<FarmerName token={token} name={farmer.fullName} />} note={<Village name={portalData.farmer.villageName} nameHi={portalData.farmer.villageNameHi} />} actions={<ReadAloud name={farmer.fullName} data={portalData} newTimes={times.filter((time) => time.answer === "waiting").length} toAnswer={jobs.filter((job) => !job.disputed).length} />} />
        <SavedCopy madeAt={new Date().getTime()} paths={[`/f/${token}`, ...portalData.invoices.slice(0, BILLS_TO_SAVE).map((bill) => `/f/${token}/bill/${bill.id}`)]} />
        <div className="grid gap-6 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start lg:gap-10">
          <div className="grid min-w-0 gap-6">
            <NewTimes token={token} times={times} />
            <CheckJobs token={token} jobs={jobs} bookings={portalData.bookings} />
            <AskForMachine token={token} options={options} listens={canListen()} waiting={portalData.asks.length > 0} busy={busy} />
          </div>
          <FarmerPortalContent data={portalData} token={token} farmerId={farmer.id} today={today} toCheck={jobs.map((job) => job.id)} upi={upiAccount()} online={onlinePay()} />
        </div>
      </main>
    </div>
    </OfficePhone>
  );
}
