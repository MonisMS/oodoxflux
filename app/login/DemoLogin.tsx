"use client";
import { CalendarDays, ChartColumn, Tractor, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { ROLES, type Role } from "@/shared/roles";

const ICONS: Record<Role, LucideIcon> = { owner: ChartColumn, staff: CalendarDays, operator: Tractor };

/** One tap opens the app as each kind of user. Shown only when DEMO_LOGIN=on. */
export function DemoLogin() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function open(role: Role) {
    setBusy(true);
    setProblem("");
    try {
      const { home } = await call<{ home: string }>("/api/auth/demo", { body: { role } });
      window.location.assign(home);
    } catch (error) {
      setBusy(false);
      setProblem(error instanceof ApiError && error.status === 0 ? t("errors.noConnection") : t("api.SERVER_ERROR"));
    }
  }
  return (
    <section className="demo" aria-labelledby="demo-login">
      <h2 id="demo-login" className="font-semibold">{t("auth.demo")}</h2>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {ROLES.map((role) => {
          const Icon = ICONS[role];
          return (
            <button key={role} type="button" className={ui.secondary} disabled={busy} onClick={() => void open(role)}>
              <Icon size={20} aria-hidden />
              <strong>{t(`roles.${role}`)}</strong>
              <span>{t(`auth.demoAbout.${role}`)}</span>
            </button>
          );
        })}
      </div>
      {problem && <p role="alert" className="mt-2 text-sm text-danger">{problem}</p>}
    </section>
  );
}
