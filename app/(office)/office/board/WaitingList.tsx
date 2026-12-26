"use client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import type { QueueRow } from "@/shared/schemas/board";
import { Day } from "../khata/parts";
import { QueuePlan } from "./QueuePlan";
import { ReasonForm, useName } from "./parts";
import { SlotForm } from "./SlotForm";

/** Farmers waiting for a machine, first asked first, for each service. */
export function WaitingList({ rows, onBooked, onPlanned }: { rows: QueueRow[]; onBooked: (day: string, farmer: string) => void; onPlanned: (day: string) => void }) {
  const { t } = useTranslation();
  const name = useName();
  const [only, setOnly] = useState("");
  const [open, setOpen] = useState<{ id: number; what: "time" | "up" | "cancel" } | null>(null);
  const [notice, setNotice] = useState("");
  const groups = new Map<string, QueueRow[]>();
  for (const row of rows) {
    const key = `${row.serviceId}-${row.toolKind ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const title = (row: QueueRow) => (row.toolKind ? t(`board.tool.${row.toolKind}`) : name(row.serviceName, row.serviceNameHi));
  return (
    <div className="grid gap-4">
      <QueuePlan onSaved={onPlanned} />
      {notice && <p role="status" className="rounded-xl bg-gold-50 p-3 text-sm font-medium text-gold-700">{notice}</p>}
      {rows.length === 0 ? <p className={`${ui.card} p-6`}>{t("board.queue.empty")}</p> : <p className="text-sm text-muted">{t("board.queue.help")}</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("board.queue.filter")}>
        {[["", t("board.queue.all")] as const, ...[...groups].map(([key, list]) => [key, `${title(list[0]!)} (${list.length})`] as const)].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={only === key} onClick={() => setOnly(key)} className={`min-h-11 rounded-xl border px-3 text-sm font-medium ${only === key ? "border-brand-600 bg-brand-100" : "border-line bg-surface"}`}>{label}</button>
        ))}
      </div>
      {[...groups].filter(([key]) => !only || !groups.has(only) || key === only).map(([key, list]) => {
        const highest = Math.max(...list.map((row) => row.priority));
        return (
          <section key={key} className={`${ui.card} p-4 sm:p-6`}>
            <h2 className="text-lg font-bold">{title(list[0]!)}</h2>
            <ol className="mt-2 divide-y divide-line [&>li]:py-5">
              {list.map((row) => {
                const isOpen = (what: string) => open?.id === row.bookingId && open.what === what;
                const close = () => setOpen(null);
                return (
                  <li key={row.bookingId} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-100 font-bold text-brand-800">{row.position}</span>
                        <div>
                          <p className="font-semibold">{row.farmerName}</p>
                          <p className="text-sm text-muted">
                            {name(row.villageName, row.villageNameHi)} · <a className="underline" href={`tel:${row.farmerPhone}`}>{row.farmerPhone}</a>
                            {row.crop && ` · ${t(`board.crop.${row.crop}`)}`} · {Number(row.quantity)} {t(`khata.unit.${row.unit}`)}
                          </p>
                          <p className="text-sm text-muted">{t("board.queue.wants")} <Day day={row.preferredDate} /></p>
                          {row.overrideReason && <p className="mt-1 rounded-lg bg-gold-50 px-2 py-1 text-sm text-gold-700">{t("board.queue.movedUp", { reason: row.overrideReason })}</p>}
                        </div>
                      </div>
                      {open?.id !== row.bookingId && (
                        <div className="flex flex-wrap gap-2">
                          {row.suggestedHours !== null && <button type="button" className={ui.primary} onClick={() => setOpen({ id: row.bookingId, what: "time" })}>{t("board.queue.give")}</button>}
                          {row.position > 1 && row.priority < 9 && <button type="button" className={`${ui.secondary} min-h-12`} onClick={() => setOpen({ id: row.bookingId, what: "up" })}>{t("board.queue.up")}</button>}
                          <button type="button" className={`${ui.secondary} min-h-12 text-danger!`} onClick={() => setOpen({ id: row.bookingId, what: "cancel" })}>{t("board.cancel")}</button>
                        </div>
                      )}
                    </div>
                    {isOpen("time") && (
                      <SlotForm bookingId={row.bookingId} serviceId={row.serviceId} villageId={row.villageId} crop={row.crop} day={row.preferredDate} hours={row.suggestedHours ?? 1} button={t("board.queue.save")}
                        onDone={(day) => { close(); onBooked(day, row.farmerName); }} onClose={close} />
                    )}
                    {isOpen("up") && (
                      <ReasonForm
                        help={t("board.queue.upHelp", { name: row.farmerName })}
                        button={t("board.queue.upSave")}
                        path={`/api/bookings/${row.bookingId}/move-up`}
                        body={{ priority: Math.min(highest + 1, 9) }}
                        onDone={(res) => {
                          close();
                          const moved = res as { from?: number; to?: number } | undefined;
                          if (moved && moved.from !== undefined && moved.from === moved.to) {
                            setNotice(t("board.queue.maxPriority", { position: moved.to }));
                          } else {
                            setNotice("");
                          }
                        }}
                        onClose={close}
                      />
                    )}
                    {isOpen("cancel") && <ReasonForm help={t("board.cancelHelp")} button={t("board.cancelSave")} path={`/api/bookings/${row.bookingId}/cancel`} onDone={close} onClose={close} />}
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
