"use client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Notice, Section, Segments, Sheet, Paged } from "@/components/kit";
import { ui } from "@/lib/ui";
import type { QueueRow } from "@/shared/schemas/board";
import { Day } from "../khata/parts";
import { QueuePlan } from "./QueuePlan";
import { OnlyOne, ReasonForm, useName } from "./parts";
import { SlotForm } from "./SlotForm";

const ACTION = "px-3! md:min-h-9!";

/** Farmers waiting for a machine, first asked first, for each service. */
export function WaitingList({ rows, linked = null, onBooked, onPlanned }: { rows: QueueRow[]; /** Show only this booking, while it still waits. */ linked?: number | null; onBooked: (day: string, farmer: string) => void; onPlanned: (day: string) => void }) {
  const { t } = useTranslation();
  const name = useName();
  const [only, setOnly] = useState("");
  const [open, setOpen] = useState<{ id: number; what: "time" | "up" | "cancel" } | null>(null);
  const [notice, setNotice] = useState("");
  const one = rows.find((row) => row.bookingId === linked);
  const groups = new Map<string, QueueRow[]>();
  for (const row of one ? [one] : rows) {
    const key = `${row.serviceId}-${row.toolKind ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const title = (row: QueueRow) => (row.toolKind ? t(`board.tool.${row.toolKind}`) : name(row.serviceName, row.serviceNameHi));
  const chosen = open && rows.find((row) => row.bookingId === open.id);
  const close = () => setOpen(null);
  const ask = (row: QueueRow, what: "time" | "up" | "cancel") => () => { setNotice(""); setOpen({ id: row.bookingId, what }); };
  return (
    <QueuePlan onSaved={onPlanned}>
      {notice && <Notice role="status" tone="warn">{notice}</Notice>}
      {one && <OnlyOne name={one.farmerName} />}
      {rows.length === 0 && <Empty>{t("board.queue.empty")}</Empty>}
      {groups.size > 1 && (
        <div>
          <Segments
            label={t("board.queue.filter")}
            value={groups.has(only) ? only : ""}
            items={[{ value: "", label: t("board.queue.all") }, ...[...groups].map(([key, list]) => ({ value: key, label: `${title(list[0]!)} (${list.length})` }))]}
            onSelect={setOnly}
          />
        </div>
      )}
      {[...groups].filter(([key]) => !only || !groups.has(only) || key === only).map(([key, list]) => (
        <Section key={key} title={title(list[0]!)}>
          <Paged rows={list}>{(page) => (
            <table className="data md:table-fixed">
              <thead>
                <tr>
                  <th className="md:w-[25%]">{t("home.farmer")}</th>
                  <th className="md:w-[13%]">{t("auth.phone")}</th>
                  <th>{t("board.work")}</th>
                  <th className="md:w-[12%]">{t("board.queue.wants")}</th>
                  <th className="md:w-[34%]"><span className="sr-only">{t("replan.action")}</span></th>
                </tr>
              </thead>
              <tbody>
                {page.map((row) => (
                  <tr key={row.bookingId}>
                    <td>
                      <span className="flex gap-3">
                        <span className="w-5 shrink-0 text-muted">{row.position}</span>
                        <span>
                          <span className="block font-medium">{row.farmerName}</span>
                          <span className="block text-sm text-muted">
                            {name(row.villageName, row.villageNameHi)}
                            <span className="md:hidden"> · <a className="underline underline-offset-2" href={`tel:${row.farmerPhone}`}>{row.farmerPhone}</a></span>
                          </span>
                          {row.overrideReason && <span className="block text-sm text-gold-700">{t("board.queue.movedUp", { reason: row.overrideReason })}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="wide-only"><a className="whitespace-nowrap hover:underline" href={`tel:${row.farmerPhone}`}>{row.farmerPhone}</a></td>
                    <td className="max-md:pl-8!">{row.crop && `${t(`board.crop.${row.crop}`)} · `}<span className="whitespace-nowrap">{Number(row.quantity)} {t(`khata.unit.${row.unit}`)}</span><span className="md:hidden"> · {t("board.queue.wantsShort")} <Day day={row.preferredDate} /></span></td>
                    <td className="wide-only"><Day day={row.preferredDate} /></td>
                    <td className="max-md:pl-8!">
                      <span className="flex flex-wrap items-center gap-1.5 max-md:mt-2 md:justify-end">
                        {row.suggestedHours !== null && <button type="button" className={`${ui.ghost} ${ACTION}`} onClick={ask(row, "time")}>{t("board.queue.give")}</button>}
                        {row.position > 1 && row.priority < 9 && <button type="button" className={`${ui.quiet} ${ACTION}`} onClick={ask(row, "up")}>{t("board.queue.up")}</button>}
                        <button type="button" className={`${ui.quiet} ${ACTION} hover:bg-danger-50! hover:text-danger!`} onClick={ask(row, "cancel")}>{t("board.queue.cancel")}</button>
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
