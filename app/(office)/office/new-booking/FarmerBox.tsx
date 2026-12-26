"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarClock, IndianRupee, PhoneIncoming } from "lucide-react";
import { Command as CommandPrimitive } from "cmdk";
import Link from "next/link";
import { useEffect, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { call } from "@/lib/api-client";
import { dateText, indiaDay, timeText } from "@/shared/dates";
import { formatMoney } from "@/shared/format";
import type { FarmerListItem, FarmerLookupResult } from "@/shared/schemas/farmers";
import { villageLabel } from "../farmers/VillagePicker";
import { useClock } from "./TimePicker";

const SHOWN = 5;

/** A text box that also lists saved farmers while a name, or part of a number, is typed. */
export function FarmerBox({ label, value, onValue, onFound, className, ...props }: Omit<ComponentProps<typeof CommandPrimitive.Input>, "value" | "onValueChange"> & {
  label: string; value: string; onValue: (value: string) => void; onFound: (phone: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const typed = value.trim();
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed), 200);
    return () => clearTimeout(timer);
  }, [typed]);
  const isNumber = /^\d+$/.test(typed);
  const worth = open && (isNumber ? typed.length >= 4 && typed.length < 10 : typed.length >= 2);
  const list = useQuery({
    queryKey: ["farmers", "find", search], enabled: worth && search.length >= 2, placeholderData: keepPreviousData,
    queryFn: () => call<{ items: FarmerListItem[] }>(`/api/farmers?${new URLSearchParams({ q: search, sort: "match", pageSize: String(SHOWN) })}`),
  });
  // Older answers may still show for a moment, but choosing one would be a mistake.
  const settled = search === typed && !list.isFetching;
  const farmers = worth && list.data ? list.data.items : [];
  return (
    <Command shouldFilter={false} vimBindings={false} label={label} className="relative h-auto overflow-visible bg-transparent">
      <CommandPrimitive.Input
        {...props} asChild value={value} onValueChange={(next) => { setOpen(true); onValue(next); }}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          // With no list open, Enter belongs to the form.
          if (farmers.length === 0) event.stopPropagation();
        }}
      >
        <Input className={className} />
      </CommandPrimitive.Input>
      {farmers.length > 0 && (
        // The box keeps the cursor while a farmer is tapped, so the list does not close first.
        <CommandList onMouseDown={(event) => event.preventDefault()} aria-busy={!settled} className="absolute top-full left-0 z-30 mt-1 w-full min-w-72 rounded-md border border-border bg-popover shadow-md">
          <CommandGroup heading={t("menu.farmers")}>
            {farmers.map((farmer) => (
              <CommandItem key={farmer.id} value={String(farmer.id)} onSelect={() => { if (settled) { setOpen(false); onFound(farmer.phone); } }} className="justify-between gap-3 pointer-coarse:min-h-11">
                <span className="grid min-w-0"><span className="truncate font-medium">{farmer.fullName}</span><span className="truncate text-xs text-muted-foreground">{villageLabel({ name: farmer.villageName, nameHi: farmer.villageNameHi }, i18n.language)}</span></span>
                <span className="shrink-0 tabular-nums">{farmer.phone}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      )}
    </Command>
  );
}

const LINK = "font-semibold text-brand-700 underline underline-offset-2";

/** What to know before booking: money they owe, work already booked, and what they asked for. Nothing shows when there is nothing to say. */
export function FarmerNews({ phone, farmer, requestId }: { phone: string; /** When it is already known. */ farmer?: NonNullable<FarmerLookupResult["farmer"]>; /** The request that is open now. */ requestId?: number | undefined }) {
  const { t, i18n } = useTranslation();
  const clock = useClock();
  // Read again on the way back to a half-filled form, because a bill may be paid by then.
  const fresh = useQuery({ queryKey: ["farmers", "about", phone], queryFn: () => call<FarmerLookupResult>(`/api/farmers/lookup?phone=${phone}`), staleTime: 0, ...(farmer && { initialData: { farmer } }) });
  const known = fresh.data?.farmer ?? farmer;
  if (!known) return null;
  const { due, overdueSince, bookings, requests } = known.about;
  const work = (item: { serviceName: string | null; serviceNameHi: string | null }) => villageLabel({ name: item.serviceName!, nameHi: item.serviceNameHi }, i18n.language);
  const open = requests.filter((request) => request.id !== requestId);
  if (!(Number(due) > 0) && !bookings.length && !open.length) return null;
  const line = "flex items-start gap-2 [&>svg]:mt-0.5 [&>svg]:shrink-0";
  return (
    <ul className="grid gap-1.5 rounded-lg bg-canvas px-3 py-2.5 text-sm sm:col-span-2">
      {Number(due) > 0 && (
        <li className={`${line} ${overdueSince ? "text-danger" : ""}`}><IndianRupee aria-hidden size={16} />
          <span>{overdueSince ? t("desk.owesLate", { amount: formatMoney(due), date: dateText(new Date(`${overdueSince}T12:00:00+05:30`), i18n.language) }) : t("desk.owes", { amount: formatMoney(due) })} <Link href={`/office/farmers/${known.id}`} className={LINK}>{t("desk.openFarmer")}</Link></span>
        </li>
      )}
      {bookings.map((booking) => (
        <li key={booking.id} className={line}><CalendarClock aria-hidden size={16} />
          <span>{booking.startsAt
            ? t("desk.alreadyBooked", { work: work(booking), when: `${dateText(new Date(booking.startsAt), i18n.language)}, ${timeText(new Date(booking.startsAt), i18n.language, clock)}` })
            : t("desk.alreadyWaiting", { work: work(booking) })} <Link href={boardLink(booking.id, booking.startsAt)} className={LINK}>{t("desk.see")}</Link></span>
        </li>
      ))}
      {open.map((request) => (
        <li key={request.id} className={line}><PhoneIncoming aria-hidden size={16} />
          <span className="min-w-0">{request.serviceName ? t("desk.askedFor", { work: work(request) }) : t("desk.asked")}, <When at={request.receivedAt} /> <Link href={`/office/new-booking?request=${request.id}`} className={LINK}>{t("desk.fillFromThis")}</Link></span>
        </li>
      ))}
    </ul>
  );
}

/** Opens this one booking on the board, or in the waiting list. */
export const boardLink = (id: number, startsAt: string | null) =>
  startsAt ? `/office/board?booking=${id}&day=${indiaDay(new Date(startsAt))}` : `/office/board?view=queue&booking=${id}`;
