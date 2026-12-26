import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { reviewList } from "@/server/jobs/review";
import { OFFICE } from "@/shared/roles";

export const GET = api(OFFICE, async () => reviewList(getDb()));
