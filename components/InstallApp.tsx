"use client";
import { Download } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";

interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
}
let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
function set(next: InstallEvent | null) {
  offer = next;
  for (const tell of listeners) tell();
}
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** Makes the site installable and able to open without signal. Once, in the root layout. */
export function InstallApp() {
  useEffect(() => {
    const keep = (event: Event) => {
      // Our own button asks, instead of the browser's banner.
      event.preventDefault();
      set(event as InstallEvent);
    };
    const installed = () => set(null);
    window.addEventListener("beforeinstallprompt", keep);
    window.addEventListener("appinstalled", installed);
    // Not while developing: it would keep showing old files.
    if (process.env.NODE_ENV === "production") void navigator.serviceWorker?.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
    return () => {
      window.removeEventListener("beforeinstallprompt", keep);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  return null;
}

/** Shown only when this browser can install the app and has not done so yet. */
export function InstallButton({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const ask = useSyncExternalStore(subscribe, () => offer, () => null);
  if (!ask) return null;
  return (
    <button type="button" className={compact ? ui.secondary : `${ui.secondary} min-h-13! w-full text-[1.0625rem]!`} onClick={() => void ask.prompt().finally(() => set(null))}>
      <Download aria-hidden size={compact ? 16 : 20} /> {t("app.install")}
    </button>
  );
}
