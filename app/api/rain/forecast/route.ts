import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { rainForecast } from "@/server/rain/auto";
import { OFFICE } from "@/shared/roles";

export const GET = api(OFFICE, () => rainForecast(getDb()));
