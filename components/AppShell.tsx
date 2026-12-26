"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { MENU, type Role } from "@/shared/roles";
import { LanguageToggle } from "./LanguageToggle";
import { Logo } from "./Logo";

/** The frame around every signed-in screen: name, menu, language and sign out. */
export function AppShell({ role, name, children }: { role: Role; name: string; children: ReactNode }) {
  const { t } = useTranslation();
  const path = usePathname();
  const [leaving, setLeaving] = useState(false);
  async function signOut() {
    setLeaving(true);
    try {
      await call("/api/auth/logout", { method: "POST" });
      // A full page load, so nothing from this login stays in memory for the next person.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    } catch {
      setLeaving(false);
    }
  }
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Logo />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted">
              {name} · {t(`roles.${role}`)}
            </span>
            <LanguageToggle />
            <button type="button" className={ui.secondary} onClick={signOut} disabled={leaving}>
              {t("app.signOut")}
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-3 pb-2">
          {MENU[role].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={path === item.href ? "page" : undefined}
              className="flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 text-sm font-medium hover:bg-brand-50 aria-[current=page]:bg-brand-600 aria-[current=page]:text-white"
            >
              {t(item.label)}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 p-4">{children}</main>
    </div>
  );
}
