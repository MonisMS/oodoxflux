"use client";
import { CalendarDays, ChartColumn, Sprout, Tractor, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { useNavigationBusy } from "@/lib/useNavigationBusy";
import { DEMO_ROLES, type DemoRole } from "@/shared/schemas/auth";

const ICONS: Record<DemoRole, LucideIcon> = { owner: ChartColumn, staff: CalendarDays, operator: Tractor, farmer: Sprout };

/** One tap opens the app as each kind of user. Shown only when DEMO_LOGIN=on. */
export function DemoLogin() {
  const { t } = useTranslation();
  const [busy, setBusy] = useNavigationBusy();
  const [problem, setProblem] = useState("");
  async function open(role: DemoRole) {
    setBusy(true);
    setProblem("");
    try {
      const { home } = await call<{ home: string }>("/api/auth/demo", { body: { role } });
      window.location.assign(home);
    } catch (error) {
      setBusy(false);
      setProblem(
        error instanceof ApiError
          ? (error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message))
          : t("api.SERVER_ERROR"),
      );
    }
  }
  return (
    <section className="grid gap-2" aria-labelledby="demo-login">
      <h2
        id="demo-login"
        className="flex items-center gap-3 text-sm font-sans font-normal text-muted before:h-px before:flex-1 before:bg-line-strong after:h-px after:flex-1 after:bg-line-strong"
      >
        {t("auth.demo")}
      </h2>
      <div className="grid grid-cols-2 gap-2">
        {DEMO_ROLES.map((role) => {
          const Icon = ICONS[role];
          return (
            <button key={role} type="button" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-1 text-[0.9375rem] font-semibold hover:border-leaf hover:bg-brand-50 disabled:opacity-55" disabled={busy} onClick={() => void open(role)}>
              <Icon size={19} data-login-icon={role} className="shrink-0 text-leaf" aria-hidden />
              {t(`roles.${role}`)}
            </button>
          );
        })}
      </div>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
    </section>
  );
}
