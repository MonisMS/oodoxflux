"use client";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BOOKING_STEPS, type PortalBooking } from "@/shared/schemas/portal";

/** How far one booking has come. Each part of a field split by a breakdown is its own booking, so it says which part it is. */
export function BookingSteps({ booking }: { booking: PortalBooking }) {
  const { t } = useTranslation();
  if (!booking.step) return null;
  const now = BOOKING_STEPS.indexOf(booking.step);
  const note = booking.step === "received" ? "received" : booking.step === "finished" ? booking.answer : null;
  return (
    <div className="mt-2 rounded-lg bg-canvas px-4 py-3">
      {booking.isRest && <p className="mb-2">{t("portal.steps.isRest")}</p>}
      {booking.hasRest && <p className="mb-2">{t("portal.steps.hasRest")}</p>}
      <ol aria-label={t("portal.steps.title")} className="grid gap-1.5">
        {BOOKING_STEPS.map((step, index) => {
          const working = index === now && step === "working";
          const done = index <= now && !working;
          return (
            <li key={step} aria-current={index === now ? "step" : undefined} className="flex gap-3">
              <span aria-hidden className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 ${index <= now ? "border-brand-600" : "border-line-strong"} ${done ? "bg-brand-600 text-white" : ""}`}>
                {done ? <Check size={13} strokeWidth={3} /> : working && <span className="size-2 rounded-full bg-brand-600" />}
              </span>
              <span>
                <span className={index === now ? "font-semibold" : index > now ? "text-muted" : ""}>{t(`portal.steps.${step === "working" && index < now ? "started" : step}`)}</span>
                <span className="sr-only">: {t(`portal.steps.${working ? "now" : done ? "done" : "later"}`)}</span>
                {index === now && note && <span className="block text-sm">{t(`portal.steps.notes.${note}`)}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
