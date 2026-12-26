import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ComingSoon } from "@/components/ComingSoon";
import { LanguageToggle } from "@/components/LanguageToggle";
import { getDb } from "@/server/db";
import { readFarmerLink } from "@/server/farmers/link";
import { newTimesFor } from "@/server/scheduling/replan";
import { NewTimes } from "./NewTimes";

// The address is the key to this page, so it must not leak to search engines or other sites.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

/** A farmer's private page, opened from a message. Show only rows that belong to farmer.id. */
export default async function FarmerLinkPage({ params }: PageProps<"/f/[token]">) {
  const { token } = await params;
  const farmer = await readFarmerLink(getDb(), token);
  if (!farmer) notFound();
  const times = await newTimesFor(getDb(), farmer.id);
  return (
    <main className="mx-auto max-w-xl p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="font-semibold">{farmer.fullName}</p>
        <LanguageToggle />
      </div>
      <NewTimes token={token} times={times} />
      <ComingSoon title="link.title" builder="Ansh" />
    </main>
  );
}
