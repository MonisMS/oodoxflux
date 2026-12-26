import { notFound } from "next/navigation";
import { requirePage } from "@/server/auth/session";
import { getDb, rows, sql } from "@/server/db";
import { getFarmerProfile, listGroupOptions, listVillages } from "@/server/farmers";
import { farmerPath } from "@/server/farmers/link";
import { OFFICE } from "@/shared/roles";
import { FarmerProfileScreen } from "./FarmerProfileScreen";

export default async function FarmerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage(OFFICE);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const [profile, villages, groups, [link]] = await Promise.all([
    getFarmerProfile(db, id),
    listVillages(db),
    listGroupOptions(db),
    rows<{ version: number }>(db, sql`SELECT link_version AS version FROM farmer WHERE id = ${id}`),
  ]);
  if (!profile || !link) notFound();
  return <FarmerProfileScreen initialProfile={profile} villages={villages} groups={groups} ownPage={farmerPath(id, link.version)} />;
}
