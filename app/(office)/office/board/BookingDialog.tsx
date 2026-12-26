"use client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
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
    <dialog ref={box} onCancel={onClose} aria-label={t("board.open")} className="m-auto w-[min(44rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-surface p-4 text-ink backdrop:bg-black/40 sm:p-6">
      <button className="float-right ml-2 grid size-11 place-items-center rounded-full bg-canvas" type="button" aria-label={t("design.close")} onClick={onClose}><X size={20}/></button>
      {booking.isPending && <p>{t("jobs.loading")}</p>}
      <Problem text={booking.isError ? errorText(booking.error) : undefined} />
      {b && (
        <>
          <h2 className="text-xl font-bold">{b.farmerName}</h2>
          <p className="text-muted">
            {name(b.villageName, b.villageNameHi)} · <a className="underline" href={`tel:${b.farmerPhone}`}>{b.farmerPhone}</a>
          </p>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <Fact label={t("board.work")}>{name(b.serviceName, b.serviceNameHi)}{b.crop && `, ${t(`board.crop.${b.crop}`)}`}</Fact>
            <Fact label={t("board.field")}>{b.fieldLabel} {b.acres && `(${b.acres} ${t("jobs.acresUnit")})`}</Fact>
            {b.startsAt && <Fact label={t("board.starts")}><When at={b.startsAt} /></Fact>}
            {b.machines.length > 0 && <Fact label={t("board.with")}>{b.machines.map((m) => m.code).join(" + ")}</Fact>}
            {b.operator && <Fact label={t("board.operators")}>{b.operator.name}, <a className="underline" href={`tel:${b.operator.phone}`}>{b.operator.phone}</a></Fact>}
          </dl>
          {!b.canChange && <p className="mt-4 rounded-xl bg-canvas p-3 text-sm">{t("board.started")}</p>}
          {change === "move" && b.startsAt && b.endsAt && (
            <SlotForm bookingId={b.id} serviceId={b.serviceId} villageId={b.villageId} crop={b.crop} day={indiaDay(new Date(b.startsAt))}
              hours={Math.round((Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 1_800_000) / 2} now={b} button={t("board.saveMove")} onDone={onMoved} onClose={() => setChange(null)} />
          )}
          {change === "cancel" && <ReasonForm help={t("board.cancelHelp")} button={t("board.cancelSave")} path={`/api/bookings/${b.id}/cancel`} onDone={onClose} onClose={() => setChange(null)} />}
        </>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {b?.canChange && change === null && (
          <>
            <button type="button" className={ui.primary} onClick={() => setChange("move")}>{t("board.move")}</button>
            <button type="button" className={`${ui.secondary} min-h-12 text-danger!`} onClick={() => setChange("cancel")}>{t("board.cancel")}</button>
          </>
        )}
        <button type="button" className={`${ui.secondary} min-h-12`} onClick={onClose}>{t("board.close")}</button>
      </div>
    </dialog>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="rounded-xl bg-canvas p-3"><dt className="text-sm text-muted">{label}</dt><dd className="font-medium">{children}</dd></div>
);
