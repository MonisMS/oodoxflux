import { api, readId } from "@/server/api";
import { boardBooking } from "@/server/board";
import { getDb } from "@/server/db";
import { OFFICE } from "@/shared/roles";

export const GET = api<RouteContext<"/api/board/bookings/[id]">>(OFFICE, async ({ context }) => boardBooking(getDb(), await readId(context.params)));
