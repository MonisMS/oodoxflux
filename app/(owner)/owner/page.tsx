import { BusinessView } from "@/components/BusinessView";
import { requirePage } from "@/server/auth/session";
import { businessReport } from "@/server/business";
import { getDb } from "@/server/db";
import { periodSchema } from "@/shared/schemas/business";
import { SharePanel } from "./SharePanel";

export default async function BusinessPage({ searchParams }: PageProps<"/owner">) {
  await requirePage(["owner"]);
  const report = await businessReport(getDb(), periodSchema.parse((await searchParams).period));
  return (
    <div className="grid grid-cols-1 gap-5">
      <BusinessView report={report} path="/owner" />
      <SharePanel />
    </div>
  );
}
