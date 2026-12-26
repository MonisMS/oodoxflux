import { BusinessView } from "@/components/BusinessView";
import { ExcelButton } from "@/components/ExcelButton";
import { requirePage } from "@/server/auth/session";
import { businessReport } from "@/server/business";
import { dieselCheck } from "@/server/business/diesel";
import { getDb } from "@/server/db";
import { periodSchema } from "@/shared/schemas/business";
import { DieselPanel } from "./DieselPanel";
import { SharePanel } from "./SharePanel";

export default async function BusinessPage({ searchParams }: PageProps<"/owner">) {
  await requirePage(["owner"]);
  const [report, diesel] = await Promise.all([businessReport(getDb(), periodSchema.parse((await searchParams).period)), dieselCheck(getDb())]);
  return (
    <div className="grid grid-cols-1 gap-10">
      <BusinessView report={report} path="/owner" actions={<ExcelButton href={`/api/business/export?period=${report.period}`} />} />
      <DieselPanel check={diesel} />
      <SharePanel />
    </div>
  );
}
