import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ComingSoon } from "@/components/ComingSoon";
import { getDb } from "@/server/db";
import { readFarmerLink } from "@/server/farmers/link";

// The address is the key to this page, so it must not leak to search engines or other sites.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

/** A farmer's private page, opened from a message. Show only rows that belong to farmer.id. */
export default async function FarmerLinkPage({ params }: PageProps<"/f/[token]">) {
  const farmer = await readFarmerLink(getDb(), (await params).token);
  if (!farmer) notFound();
  return (
    <main className="mx-auto max-w-xl p-4">
      <p className="mb-3 font-semibold">{farmer.fullName}</p>
      <ComingSoon title="link.title" builder="Ansh" />
    </main>
  );
}
