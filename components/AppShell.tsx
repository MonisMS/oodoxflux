"use client";
import * as Dialog from "@radix-ui/react-dialog";
import {
  HandCoins,
  House,
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  Users,
  UserCog,
  UserRound,
  Tractor,
  CloudRain,
  Wallet,
  Settings2,
  ChartColumn,
  Wrench,
  MessagesSquare,
  CalendarSync,
  ClipboardCheck,
  Menu,
  X,
  LogOut,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { useNavigationBusy } from "@/lib/useNavigationBusy";
import { forgetDrafts } from "@/lib/draft";
import { forgetFarmerPages } from "@/lib/offline/pages";
import { forgetJobs, waitingCount } from "@/lib/offline/store";
import { HOME, MENU, type Role } from "@/shared/roles";
import { AccountsWaiting } from "./AccountsWaiting";
import { FindFarmer } from "./FindFarmer";
import { LanguageToggle, quiet } from "./LanguageToggle";
import { Logo } from "./Logo";

const groups = {
  work: ["myJobs", "myAccount"],
  overview: ["office", "business", "flow"],
  plan: ["newBooking", "requests", "board", "replan", "review", "rain"],
  people: ["farmers", "groups", "khata", "messages", "accounts", "people"],
  fleet: ["tools", "machines", "rates"],
};
const icons: Record<string, LucideIcon> = {
  "menu.myJobs": ClipboardList,
  "menu.myAccount": Wallet,
  "menu.office": House,
  "menu.business": ChartColumn,
  "menu.flow": Waypoints,
  "menu.newBooking": CalendarPlus,
  "menu.requests": ClipboardList,
  "menu.board": CalendarDays,
  "menu.replan": CalendarSync,
  "menu.review": ClipboardCheck,
  "menu.rain": CloudRain,
  "menu.farmers": UserRound,
  "menu.groups": Users,
  "menu.people": UserCog,
  "menu.khata": Wallet,
  "menu.accounts": HandCoins,
  "menu.messages": MessagesSquare,
  "menu.tools": Wrench,
  "menu.machines": Tractor,
  "menu.rates": Settings2,
};

/** The frame around every signed-in screen: name, menu, language and sign out. */
export function AppShell({ role, name, children }: { role: Role; name: string; children: ReactNode }) {
  const { t } = useTranslation();
  const path = usePathname();
  const [leaving, setLeaving] = useNavigationBusy();
  // For every login: job photos are kept on office computers too.
  const forget = async () => {
    await forgetJobs();
    await forgetFarmerPages();
    forgetDrafts();
  };
  async function signOut() {
    const count = waitingCount();
    if (count > 0 && !window.confirm(t("offline.leave", { count }))) return;
    setLeaving(true);
    try {
      await call("/api/auth/logout", { method: "POST" });
      await forget();
      // A full page load, so nothing from this login stays in memory for the next person.
      window.location.replace("/login");
    } catch {
      // Without signal the login cannot be closed, but farmers' details must not stay on a shared phone.
      await forget();
      setLeaving(false);
      window.alert(t("auth.stillIn"));
    }
  }
  const [open, setOpen] = useState(false);
  const items = MENU[role];
  const active =
    items.find((item) => path === item.href) ??
    items.find((item) => item.href.split("/").length > 2 && path.startsWith(item.href + "/")) ??
    // An open job belongs to My jobs.
    (role === "operator" ? items[0] : undefined);
  const link = (item: (typeof items)[number], text = t(item.label)) => {
    const Icon = icons[item.label] ?? House;
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setOpen(false)}
        aria-current={active === item ? "page" : undefined}
      >
        <Icon size={18} strokeWidth={1.9} aria-hidden />
        {text}
        {(item.label === "menu.accounts" || item.label === "menu.myAccount") && <AccountsWaiting />}
      </Link>
    );
  };
  const sections = Object.entries(groups).map(([group, keys]) => {
    const links = keys.flatMap((k) => items.filter((i) => i.label === "menu." + k));
    return links.length ? (
      <div key={group}>
        {group !== "work" && <p>{t("design." + group)}</p>}
        {links.map((item) => link(item))}
      </div>
    ) : null;
  });
  const account = (
    <div className="grid gap-1 border-t border-line pt-3">
      <p className="px-2.5 leading-tight">
        <strong className="block truncate font-semibold">{name}</strong>
        <span className="text-[0.8125rem] text-muted">{t("roles." + role)}</span>
      </p>
      <div className="flex flex-wrap items-center">
        <LanguageToggle />
        <button type="button" className={quiet} onClick={signOut} disabled={leaving}>
          <LogOut size={16} aria-hidden /> {t("app.signOut")}
        </button>
      </div>
    </div>
  );
  const screen = (
    <main id="main" tabIndex={-1} data-page={active?.label.slice(5)} className="screen outline-none">
      {children}
    </main>
  );
  const rail = (
    <aside className="rail" aria-label={t("app.name")}>
      <div className="px-2.5"><Logo href={HOME[role]} /></div>
      {role !== "operator" && <FindFarmer pages={items} />}
      <nav aria-label={t("design.menu")}>{sections}</nav>
      {account}
    </aside>
  );
  // The menu stands beside the page on a computer. On a phone the operator has only the top bar.
  if (role === "operator")
    return (
      <div className="workspace operator">
        {rail}
        <div className="min-w-0 overflow-x-clip">
          <header className="flex items-center justify-between gap-2 bar px-4 py-2.5 lg:hidden">
            <Logo href={HOME[role]} />
            <div className="flex shrink-0 items-center">
              <LanguageToggle />
              <button type="button" className={quiet} onClick={signOut} disabled={leaving} aria-label={t("app.signOut")}>
                <LogOut size={18} aria-hidden /> <span className="hidden sm:inline">{t("app.signOut")}</span>
              </button>
            </div>
          </header>
          {screen}
        </div>
      </div>
    );
  return (
    <div className="workspace">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed! focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4! focus:py-2.5! focus:font-semibold">{t("design.skip")}</a>
      {rail}
      <div className="min-w-0 overflow-x-clip">
        <header className="flex items-center justify-between gap-2 bar px-4 py-2 lg:hidden">
          <Logo href={HOME[role]} />
          <div className="flex items-center">
          <FindFarmer pages={items} phone />
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger aria-label={t("design.menu")} className="-mr-2 grid size-11 place-items-center rounded-lg">
              <Menu size={22} />
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="sheet-shade" />
              <Dialog.Content aria-describedby={undefined} className="rail fixed inset-y-0 left-0 z-50 w-[min(84vw,19rem)]">
                <div className="flex items-center justify-between pl-2.5">
                  <Dialog.Title><Logo href={HOME[role]} onClick={() => setOpen(false)} /></Dialog.Title>
                  <Dialog.Close aria-label={t("design.close")} className="grid size-11 place-items-center rounded-lg">
                    <X size={20} />
                  </Dialog.Close>
                </div>
                <nav>{sections}</nav>
                {account}
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          </div>
        </header>
        {screen}
        <nav className="dock" aria-label={t("design.menu")}>
          {(role === "owner" ? ["business", "office", "board", "khata"] : ["office", "board", "requests", "khata"])
            .map((key) => {
              const item = items.find((i) => i.label === "menu." + key);
              // One short word each, so the bar stays one line high.
              return item && link(item, t("dock." + key));
            })}
        </nav>
      </div>
    </div>
  );
}
