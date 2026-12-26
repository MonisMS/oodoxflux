import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listVillages, lookupFarmerByPhone } from "@/server/farmers";
import { getRequestById, listServiceOptions } from "@/server/requests";
import { canListen } from "@/server/requests/listen";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { phoneSchema } from "@/shared/schemas/farmers";
import { NewBooking } from "./NewBooking";

/** One form for every booking: empty for a call, filled in for a request (?request=12) a known farmer (?phone=) or a kind of work (?work=seed_drill). */
export default async function NewBookingPage({ searchParams }: PageProps<"/office/new-booking">) {
  const user = await requirePage(OFFICE);
  const query = await searchParams;
  const id = Number(query.request);
  const db = getDb();
  const [request, services, villages] = await Promise.all([
    Number.isSafeInteger(id) && id > 0 ? getRequestById(db, id) : null,
    listServiceOptions(db),
    listVillages(db),
  ]);
  const phone = request?.callerPhone ?? phoneSchema.safeParse(query.phone).data ?? "";
  const { farmer } = phone ? await lookupFarmerByPhone(db, phone) : { farmer: null };
  const work = typeof query.work === "string" ? query.work : "";
  // Each way in keeps its own half-filled form.
  const draft = `booking:${user.id}:${request?.id ?? ""}:${phone}:${work}`;
  return <NewBooking key={draft} draft={draft} work={work} request={request} phone={phone} farmer={farmer} services={services} villages={villages} today={indiaDay(new Date())} listens={canListen()} />;
}
