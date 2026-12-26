import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { pendingMessages } from "@/server/messages/pending";

export const GET = api(OFFICE, () => pendingMessages(getDb()));
