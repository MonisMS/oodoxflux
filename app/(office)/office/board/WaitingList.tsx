"use client";
import { ArrowUp, Ellipsis, Search, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Notice, Section, Segments, Sheet, Paged } from "@/components/kit";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import type { QueueRow } from "@/shared/schemas/board";
import { Day } from "../khata/parts";
import { QueuePlan } from "./QueuePlan";
import { OnlyOne, ReasonForm, useName } from "./parts";
import { SlotForm } from "./SlotForm";

/** Farmers waiting for a machine, first asked first, for each service. */
export function WaitingList({ rows, linked = null, onBooked, onPlanned }: { rows: QueueRow[]; /** Show only this booking, while it still waits. */ linked?: number | null; onBooked: (day: string, farmer: string) => void; onPlanned: (day: string) => void }) {
  const { t } = useTranslation();
  const name = useName();
  const [only, setOnly] = useState("");
  const [open, setOpen] = useState<{ id: number; what: "time" | "up" | "cancel" } | null>(null);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [today] = useState(() => indiaDay(Date.now()));
  const words = search.trim().toLowerCase();
  const found = words ? rows.filter((row) => [row.farmerName, row.farmerPhone, row.villageName, row.villageNameHi ?? ""].some((text) => text.toLowerCase().includes(words))) : rows;
  const one = rows.find((row) => row.bookingId === linked);
  const groups = new Map<string, QueueRow[]>();
  for (const row of one ? [one] : found) {
    const key = `${row.serviceId}-${row.toolKind ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  // One service at a time, because each has its own line. A search looks in all of them.
  const shown = groups.has(only) ? only : [...groups.keys()][0];
  const title = (row: QueueRow) => (row.toolKind ? t(`board.tool.${row.toolKind}`) : name(row.serviceName, row.serviceNameHi));
  const chosen = open && rows.find((row) => row.bookingId === open.id);
  const close = () => setOpen(null);
  const ask = (row: QueueRow, what: "time" | "up" | "cancel") => () => { setNotice(""); setOpen({ id: row.bookingId, what }); };
  return (
    <QueuePlan onSaved={onPlanned}>
      {notice && <Notice role="status" tone="warn">{notice}</Notice>}
      {one && <OnlyOne name={one.farmerName} />}
      {rows.length === 0 && <Empty>{t("board.queue.empty")}</Empty>}
      {rows.length > 0 && !one && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          {!words && groups.size > 1 && (
            <Segments
              label={t("board.queue.filter")}
              value={shown ?? ""}
              items={[...groups].map(([key, list]) => ({ value: key, label: `${title(list[0]!)} (${list.length})` }))}
              onSelect={setOnly}
            />
          )}
          <div className="relative w-full sm:w-60">
            <Search aria-hidden size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" name="search" autoComplete="off" aria-label={t("find.help")} placeholder={t("find.help")} value={search} onChange={(event) => setSearch(event.target.value)} className="h-10 bg-surface pl-9 pointer-coarse:h-11" />
          </div>
        </div>
      )}
      {rows.length > 0 && found.length === 0 && <Empty>{t("khata.nobody")}</Empty>}
      {[...groups].filter(([key]) => words || one || key === shown).map(([key, list]) => (
        <Section key={key} title={title(list[0]!)}>
          <Paged key={words} rows={list}>{(page) => (
            <table className="data md:table-fixed">
              <thead>
                <tr>
                  <th className="md:w-[30%]">{t("home.farmer")}</th>
                  <th className="md:w-[13%]">{t("auth.phone")}</th>
                  <th>{t("board.work")}</th>
                  <th className="md:w-[12%]">{t("board.queue.wants")}</th>
                  <th className="md:w-[22%]"><span className="sr-only">{t("replan.action")}</span></th>
                </tr>
              </thead>
              <tbody>
                {page.map((row) => (
                  <tr key={row.bookingId}>
                    <td>
                      <span className="flex gap-3">
                        <span className="w-5 shrink-0 text-muted">{row.position}</span>
                        <span>
                          <Link href={`/office/farmers/${row.farmerId}`} className="block font-medium hover:underline">{row.farmerName}</Link>
                          <span className="block text-sm text-muted">
                            {name(row.villageName, row.villageNameHi)}
                            <span className="md:hidden"> · <a className="underline underline-offset-2" href={`tel:${row.farmerPhone}`}>{row.farmerPhone}</a></span>
                          </span>
                          {row.overrideReason && <span className="block text-sm text-gold-700">{t("board.queue.movedUp", { reason: row.overrideReason })}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="wide-only"><a className="whitespace-nowrap hover:underline" href={`tel:${row.farmerPhone}`}>{row.farmerPhone}</a></td>
                    <td className="max-md:pl-8!">{row.crop && `${t(`board.crop.${row.crop}`)} · `}<span className="whitespace-nowrap">{Number(row.quantity)} {t(`khata.unit.${row.unit}`, { count: Number(row.quantity) })}</span><span className="md:hidden"> · <span className={row.preferredDate < today ? "text-gold-700" : ""}>{t("board.queue.wantsShort")} <Day day={row.preferredDate} /></span></span></td>
                    <td className="wide-only"><span className={row.preferredDate < today ? "text-gold-700" : ""}><Day day={row.preferredDate} /></span></td>
                    <td className="max-md:pl-8!">
                      <span className="flex flex-wrap items-center gap-1.5 max-md:mt-2 md:justify-end">
                        {row.suggestedHours === null && <Link href={`/office/tools?booking=${row.bookingId}`} className={ui.ghost}>{t("tools.handOut")}</Link>}
                        {row.suggestedHours !== null && <button type="button" className={ui.ghost} onClick={ask(row, "time")}>{t("board.queue.give")}</button>}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><button type="button" className={`${ui.quiet} w-9 px-0! pointer-coarse:w-11`} aria-label={t("requests.more", { name: row.farmerName })}><Ellipsis aria-hidden size={17} /></button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="border-border">
                            {row.position > 1 && row.priority < 9 && <DropdownMenuItem className="pointer-coarse:min-h-11" onSelect={ask(row, "up")}><ArrowUp aria-hidden /> {t("board.queue.up")}</DropdownMenuItem>}
                            <DropdownMenuItem className="pointer-coarse:min-h-11" variant="destructive" onSelect={ask(row, "cancel")}><X aria-hidden /> {t("board.cancel")}</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}</Paged>
        </Section>
      ))}
      {open && chosen && (
        <Sheet
          open
          onClose={close}
          title={t({ time: "board.queue.give", up: "board.queue.up", cancel: "board.cancel" }[open.what])}
          note={<>{chosen.farmerName}, {name(chosen.villageName, chosen.villageNameHi)} · {title(chosen)} · {t("board.queue.wants")} <Day day={chosen.preferredDate} /></>}
        >
          {open.what === "time" && (
            <SlotForm bookingId={chosen.bookingId} serviceId={chosen.serviceId} villageId={chosen.villageId} crop={chosen.crop} day={chosen.preferredDate} hours={chosen.suggestedHours ?? 1} button={t("board.queue.save")}
              onDone={(day) => { close(); onBooked(day, chosen.farmerName); }} onClose={close} />
          )}
          {open.what === "up" && (
            <ReasonForm help={t("board.queue.upHelp", { name: chosen.farmerName })} button={t("board.queue.upSave")} path={`/api/bookings/${chosen.bookingId}/move-up`}
              body={{ priority: Math.min(Math.max(...rows.filter((row) => row.serviceId === chosen.serviceId && row.toolKind === chosen.toolKind).map((row) => row.priority)) + 1, 9) }}
              onDone={(result) => {
                const moved = result as { from: number; to: number };
                close();
                if (moved.from === moved.to) setNotice(t("board.queue.maxPriority", { position: moved.to }));
              }} onClose={close} />
          )}
          {open.what === "cancel" && <ReasonForm help={t("board.cancelHelp")} button={t("board.cancelSave")} path={`/api/bookings/${chosen.bookingId}/cancel`} onDone={close} onClose={close} />}
        </Sheet>
      )}
    </QueuePlan>
  );
}
