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
    <div className="overflow-x-clip">
      <header className="bar py-2.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4"><Logo /><LanguageToggle /></div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-6 pb-16 [--side:max(1rem,calc(50vw-35rem))] [--top:1.5rem]">
        <BusinessView report={report} path={`/share/${token}`} />
      </main>
    </div>
  );
}
