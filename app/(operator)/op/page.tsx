import { requirePage } from "@/server/auth/session";
import { indiaDay } from "@/shared/dates";
import { MyJobs } from "./MyJobs";

export default async function MyJobsPage() {
  await requirePage(["operator"]);
  return <MyJobs today={indiaDay(new Date())} />;
}
