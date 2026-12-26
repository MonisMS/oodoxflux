"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Phone, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import type { BoardBooking } from "@/shared/schemas/board";
import { Problem, useErrorText } from "../khata/parts";
import { ReasonForm, useName } from "./parts";
import { SlotForm } from "./SlotForm";

/** A job tapped on the board: its details, and moving or cancelling it. */
export function BookingDialog({ id, onClose, onMoved }: { id: number; onClose: () => void; onMoved: (day: string) => void }) {
  const { t } = useTranslation();
  const name = useName();
  const errorText = useErrorText();
  const box = useRef<HTMLDialogElement>(null);
  const [change, setChange] = useState<"move" | "cancel" | null>(null);
  const booking = useQuery({ queryKey: ["board", "booking", id], queryFn: () => call<BoardBooking>(`/api/board/bookings/${id}`) });
  useEffect(() => {
    const dialog = box.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const b = booking.data;
  return (
    <dialog ref={box} onCancel={onClose} aria-label={t("board.open")} className="m-auto w-[min(42rem,calc(100vw-1.5rem))] rounded-xl bg-surface text-ink">
      <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
        <div>
          <h2>{b ? <Link href={`/office/farmers/${b.farmerId}`} className="hover:underline">{b.farmerName}</Link> : t("board.open")}</h2>
          {b && (
            <p className="text-sm text-muted">
              {name(b.villageName, b.villageNameHi)} · <a className="underline underline-offset-2 hover:text-ink" href={`tel:${b.farmerPhone}`}>{b.farmerPhone}</a>
            </p>
          )}
        </div>
        <button className="-mr-2 grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink pointer-coarse:size-11" type="button" aria-label={t("design.close")} onClick={onClose}><X size={20} aria-hidden /></button>
      </div>
      <div className="grid gap-5 px-5 py-5 sm:px-6">
        {booking.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
        <Problem text={booking.isError ? errorText(booking.error) : undefined} />
        {b && (
          <>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Fact label={t("board.work")}>{name(b.serviceName, b.serviceNameHi)}{b.crop && `, ${t(`board.crop.${b.crop}`)}`}</Fact>
              <Fact label={t("board.field")}>{b.fieldLabel} {b.acres && `(${b.acres} ${t("jobs.acresUnit")})`}</Fact>
              {b.startsAt && <Fact label={t("board.starts")}><When at={b.startsAt} /></Fact>}
              {b.machines.length > 0 && <Fact label={t("board.with")}>{b.machines.map((m) => m.code).join(" + ")}</Fact>}
              {b.operator && <Fact label={t("board.operators")}>{b.operator.name}, <a className="underline underline-offset-2" href={`tel:${b.operator.phone}`}>{b.operator.phone}</a></Fact>}
              {b.note && <div className="sm:col-span-2"><Fact label={t("board.note")}><span className="whitespace-pre-line break-words">{b.note}</span></Fact></div>}
            </dl>
            {(b.status === "scheduled" || b.status === "in_progress") && (
              <div className="grid gap-2 sm:grid-cols-2">
                {b.operator && <a className={ui.secondary} href={`tel:${b.operator.phone}`}><Phone size={16} aria-hidden /> {t("board.callOperator")}</a>}
                <a className={ui.secondary} href={`tel:${b.farmerPhone}`}><Phone size={16} aria-hidden /> {t("board.callFarmer")}</a>
              </div>
            )}
            {!b.canChange && <p className="text-sm text-muted">{t("board.started")}</p>}
            {change !== null && (
              <div className="border-t border-line pt-5">
                {change === "move" && b.startsAt && b.endsAt && (
                  <SlotForm bookingId={b.id} serviceId={b.serviceId} villageId={b.villageId} crop={b.crop} day={indiaDay(new Date(b.startsAt))}
                    hours={Math.round((Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 1_800_000) / 2} now={b} button={t("board.saveMove")} onDone={onMoved} onClose={() => setChange(null)} />
                )}
                {change === "cancel" && <ReasonForm help={t("board.cancelHelp")} button={t("board.cancelSave")} path={`/api/bookings/${b.id}/cancel`} onDone={onClose} onClose={() => setChange(null)} />}
              </div>
            )}
          </>
        )}
      </div>
      {change === null && (
        <div className="flex flex-wrap gap-2 border-t border-line px-5 py-4 sm:px-6">
          {b?.canChange && (
            <>
              <button type="button" className={ui.primary} onClick={() => setChange("move")}>{t("board.move")}</button>
              <button type="button" className={ui.danger} onClick={() => setChange("cancel")}>{t("board.cancel")}</button>
            </>
          )}
          <button type="button" className={`${ui.secondary} sm:ml-auto`} onClick={onClose}>{t("board.close")}</button>
        </div>
      )}
    </dialog>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><dt className="text-sm text-muted">{label}</dt><dd className="font-medium">{children}</dd></div>
);
