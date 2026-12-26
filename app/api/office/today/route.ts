import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { officeToday } from "@/server/office/today";
import { OFFICE } from "@/shared/roles";

export const GET = api(OFFICE, async () => officeToday(getDb()));
