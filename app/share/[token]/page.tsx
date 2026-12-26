import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BusinessView } from "@/components/BusinessView";
import { LanguageToggle } from "@/components/LanguageToggle";
import { Logo } from "@/components/Logo";
import { businessReport } from "@/server/business";
import { shareIsOpen } from "@/server/business/shares";
import { getDb } from "@/server/db";
import { periodSchema } from "@/shared/schemas/business";

// The address is the key to this page, so it must not leak to search engines or other sites.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** The owner's numbers for someone without a login, such as the bank. No farmer is named. */
export default async function SharedReportPage({ params, searchParams }: PageProps<"/share/[token]">) {
  const { token } = await params;
  const db = getDb();
  if (!(await shareIsOpen(db, token))) notFound();
  const report = await businessReport(db, periodSchema.parse((await searchParams).period));
  return (
    <main className="mx-auto grid w-full grid-cols-1 max-w-7xl gap-5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><Logo /><LanguageToggle /></div>
      <BusinessView report={report} path={`/share/${token}`} />
    </main>
  );
}
