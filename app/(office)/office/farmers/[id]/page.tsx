import { notFound } from "next/navigation";
import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getFarmerProfile, listGroupOptions, listVillages } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";
import { FarmerProfileScreen } from "./FarmerProfileScreen";

export default async function FarmerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage(OFFICE);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const db = getDb();
  const [profile, villages, groups] = await Promise.all([
    getFarmerProfile(db, id),
    listVillages(db),
    listGroupOptions(db),
  ]);
  if (!profile) notFound();
  return <FarmerProfileScreen initialProfile={profile} villages={villages} groups={groups} />;
}
