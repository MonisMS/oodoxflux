import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { listDistricts } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";

export const GET = api(OFFICE, async () => ({ items: await listDistricts(getDb()) }));
