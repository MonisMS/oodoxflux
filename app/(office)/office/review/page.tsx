import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";
import { ReviewList } from "./ReviewList";

export default async function ReviewPage() {
  await requirePage(OFFICE);
  return <ReviewList />;
}
