"use client";
import { MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import type { JobSummary } from "@/shared/schemas/jobs";

/**
 * Opens WhatsApp on the operator's phone with a message ready to send. Farmers read Hindi, whatever language this app
 * is in. It never carries the farmer's private link: that would show the operator their bills.
 */
export function TellFarmer({ job, what }: { job: JobSummary; what: "coming" | "check" }) {
  const { t, i18n } = useTranslation();
  const text = i18n.getFixedT("hi")(`tell.${what}.message`, { name: job.farmerName, work: job.serviceNameHi ?? job.serviceName, machine: job.machineCode });
  return (
    <div className="grid gap-1.5">
      <a href={`https://wa.me/91${job.farmerPhone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className={`${ui.secondary} min-h-14 text-lg`}>
        <MessageCircle aria-hidden className="size-5" /> {t(`tell.${what}.button`)}
      </a>
      <p className="text-base text-muted">{t(`tell.${what}.help`)}</p>
    </div>
  );
}
