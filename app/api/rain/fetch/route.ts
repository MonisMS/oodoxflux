import { api } from "@/server/api";
import { fetchRain } from "@/server/rain/auto";
import { OFFICE } from "@/shared/roles";

/** Gets the last week's rain now. The same runs by itself every morning. */
export const POST = api(OFFICE, () => fetchRain());
