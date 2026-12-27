"use client";
import { Download } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ui } from "@/lib/ui";

interface InstallEvent extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" } | undefined>;
}
type State = { offer: InstallEvent | null; busy: boolean; installed: boolean; offlineError: boolean };
const initial: State = { offer: null, busy: false, installed: false, offlineError: false };
let state = initial;
const listeners = new Set<() => void>();
function update(change: Partial<State>) {
  state = { ...state, ...change };
  for (const tell of listeners) tell();
}
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

async function enableOffline() {
  try {
    if (!navigator.serviceWorker) return update({ offlineError: true });
    const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    const worker = registration.installing;
    const check = () => update({ offlineError: !registration.active && worker?.state === "redundant" });
    worker?.addEventListener("statechange", check);
    check();
  } catch {
    update({ offlineError: true });
  }
}

export function InstallApp() {
  const { t } = useTranslation();
  const { offlineError } = useSyncExternalStore(subscribe, () => state, () => initial);
  useEffect(() => {
    const keep = (event: Event) => {
      event.preventDefault();
      update({ offer: event as InstallEvent, installed: false });
    };
    const installed = () => update({ installed: true, offer: null, busy: false });
    if (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone) installed();
    window.addEventListener("beforeinstallprompt", keep);
    window.addEventListener("appinstalled", installed);
    if (process.env.NODE_ENV === "production") void enableOffline();
    return () => {
      window.removeEventListener("beforeinstallprompt", keep);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  if (!offlineError) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-2 bg-canvas px-4 py-2 text-sm text-ink">
      {t("app.offlineError")}
      <button type="button" className={ui.secondary} onClick={enableOffline}>{t("app.retryInstall")}</button>
    </div>
  );
}

export function InstallButton({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const { installed, busy } = useSyncExternalStore(subscribe, () => state, () => initial);
  const [help, setHelp] = useState<"manual" | "failed" | null>(null);
  async function install() {
    if (state.busy || state.installed) return;
    const ask = state.offer;
    if (!ask) return setHelp("manual");
    // A browser offer is single-use. Consume it before awaiting the prompt.
    update({ busy: true, offer: null });
    try {
      const result = await ask.prompt();
      if (result?.outcome === "accepted") update({ installed: true });
    } catch {
      setHelp("failed");
    } finally {
      update({ busy: false });
    }
  }
  if (installed) return null;
  return (
    <>
      <button type="button" disabled={busy} aria-busy={busy} aria-label={t("app.install")}
        className={compact ? `${ui.secondary} max-lg:px-3` : `${ui.secondary} min-h-13! w-full text-[1.0625rem]!`} onClick={install}>
        <Download aria-hidden size={compact ? 16 : 20} />
        {compact && <span className="max-[22.5rem]:hidden lg:hidden">{t("app.installShort")}</span>}
        <span className={compact ? "max-lg:hidden" : undefined}>{t("app.install")}</span>
      </button>
      <Dialog open={help !== null} onOpenChange={(open) => { if (!open) setHelp(null); }}>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto bg-surface text-ink">
          <DialogTitle className="font-serif text-xl text-brand-800">{t("app.install")}</DialogTitle>
          <DialogDescription>{t(help === "failed" ? "app.installFailed" : "app.installManual")}</DialogDescription>
          <dl className="grid gap-3 text-sm">
            {["apple", "android", "desktop"].map((device) => (
              <div key={device}><dt className="font-semibold">{t(`app.devices.${device}.title`)}</dt>
                <dd>{t(`app.devices.${device}.steps`)}</dd></div>
            ))}
          </dl>
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose className={help === "failed" ? ui.secondary : ui.primary}>{t("design.close")}</DialogClose>
            {help === "failed" && <button type="button" className={ui.primary} onClick={() => {
              if (!state.offer) return window.location.reload();
              setHelp(null);
              void install();
            }}>{t("app.retryInstall")}</button>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
