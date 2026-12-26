import { notFound } from "next/navigation";
import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";
import { ReviewScreen } from "./ReviewScreen";

export default async function ReviewJobPage({ params }: PageProps<"/office/review/[id]">) {
  await requirePage(OFFICE);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  return <ReviewScreen id={id} />;
}
