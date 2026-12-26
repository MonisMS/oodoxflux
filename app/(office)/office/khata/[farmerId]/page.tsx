import { notFound } from "next/navigation";
import { requirePage } from "@/server/auth/session";
import { upiAccount } from "@/server/billing/upi";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { FarmerKhataScreen } from "./FarmerKhataScreen";

export default async function FarmerKhataPage({ params }: PageProps<"/office/khata/[farmerId]">) {
  await requirePage(OFFICE);
  const id = Number((await params).farmerId);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  return <FarmerKhataScreen farmerId={id} today={indiaDay(new Date())} upi={upiAccount()} />;
}
