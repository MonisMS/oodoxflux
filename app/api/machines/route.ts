import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { machineBoard } from "@/server/machines";
import { OFFICE } from "@/shared/roles";

export const GET = api(OFFICE, () => machineBoard(getDb()));
