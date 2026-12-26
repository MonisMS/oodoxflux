"use client";
import { CreditCard } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import type { OnlineOrder, OnlinePaid } from "@/shared/schemas/billing";

type Answer = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type Checkout = new (options: object) => { open: () => void };

/** Razorpay's window is loaded only when a farmer wants to pay. */
function loadCheckout(): Promise<Checkout> {
  const ready = () => (window as unknown as { Razorpay?: Checkout }).Razorpay;
  return new Promise((resolve, reject) => {
    if (ready()) return resolve(ready()!);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    const fail = () => { script.remove(); reject(new ApiError(0, "NO_CONNECTION", "No connection.")); };
    script.onload = () => (ready() ? resolve(ready()!) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
}

export function PayOnline({ token, amount, test }: { token: string; amount: string; test: boolean }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [paid, setPaid] = useState("");
  /** Paid at Razorpay, but our server has not heard it yet. */
  const [unsaved, setUnsaved] = useState<OnlinePaid | null>(null);

  const explain = (error: unknown) =>
    setProblem(!(error instanceof ApiError) ? t("api.SERVER_ERROR") : error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));

  async function save(done: OnlinePaid) {
    setBusy(true);
    setProblem("");
    setUnsaved(done);
    try {
      setPaid((await call<{ amount: string }>(`/api/f/${token}/pay/done`, { body: done })).amount);
      setUnsaved(null);
      router.refresh();
    } catch (error) {
      explain(error);
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    setBusy(true);
    setProblem("");
    try {
      const [Razorpay, order] = await Promise.all([loadCheckout(), call<OnlineOrder>(`/api/f/${token}/pay`, { method: "POST" })]);
      new Razorpay({
        key: order.key, order_id: order.orderId, amount: order.amount, currency: "INR", name: "Dharti Agri Rentals",
        prefill: { name: order.name, contact: `+91${order.phone}` },
        config: { display: { language: i18n.language === "hi" ? "hi" : "en" } },
        theme: { color: "#17603f" },
        handler: (answer: Answer) => void save({ orderId: answer.razorpay_order_id, paymentId: answer.razorpay_payment_id, signature: answer.razorpay_signature }),
        modal: { ondismiss: () => setBusy(false) },
      }).open();
    } catch (error) {
      explain(error);
      setBusy(false);
    }
  }

  if (paid) return <Notice tone="good" role="status"><p><strong>{t("online.paid", { amount: rupees(paid) })}</strong> {t("online.paidHelp")}</p></Notice>;
  if (Number(amount) < 1) return null;
  return (
    <div className="live-only grid justify-items-start gap-2 print:hidden">
      {unsaved
        ? <button type="button" className={ui.primary} disabled={busy} onClick={() => void save(unsaved)}>{busy ? t("auth.wait") : t("online.checkAgain")}</button>
        : <button type="button" className={ui.primary} disabled={busy} onClick={() => void pay()}><CreditCard aria-hidden className="size-4" /> {busy ? t("auth.wait") : t("online.pay", { amount: rupees(amount) })}</button>}
      <p className="text-sm text-muted">{t(unsaved ? "online.unsaved" : "online.help")}{test && ` ${t("online.test")}`}</p>
      {problem && <Notice tone="bad" role="alert"><p>{problem}</p></Notice>}
    </div>
  );
}
