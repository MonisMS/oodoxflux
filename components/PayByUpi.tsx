"use client";
import { QRCodeSVG } from "qrcode.react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import { upiLink, upiNote, type UpiAccount } from "@/shared/upi";

/**
 * A UPI QR with the amount filled in. The app cannot see the bank, so nothing is marked as paid here:
 * staff check the money and enter the payment. `tap` adds a button for a farmer on their own phone, who cannot scan it.
 * `staff` is for the office screen; everywhere else the farmer is the one reading.
 */
export function PayByUpi({ account, farmerId, amount, tap = false, staff = false }: {
  account: UpiAccount; farmerId: number; amount: string | number; tap?: boolean; staff?: boolean;
}) {
  const { t } = useTranslation();
  const link = upiLink(account, amount, upiNote(farmerId));
  if (!link) return null;
  return (
    // Not on a farmer's saved copy: the amount may already be paid.
    <div className="live-only flex flex-wrap items-center gap-4">
      <span className="rounded-xl border border-line bg-white p-2">
        <QRCodeSVG value={link} size={148} level="M" marginSize={2} title={t("upi.scan", { amount: rupees(amount) })} />
      </span>
      <div className="grid min-w-48 flex-1 gap-1.5">
        <p className="font-semibold">{t("upi.scan", { amount: rupees(amount) })}</p>
        <p className="text-sm">{account.name}<span className="block break-all text-muted">{account.id}</span></p>
        {tap && <a href={link} className={`${ui.primary} mt-1 justify-self-start print:hidden`}>{t("upi.open")}</a>}
        <p className="text-sm text-muted">{t(staff ? "upi.officeHelp" : "upi.farmerHelp")}</p>
      </div>
    </div>
  );
}
