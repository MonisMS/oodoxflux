"use client";
import { CloudOff, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { saveFarmerPages } from "@/lib/offline/pages";
import { ui } from "@/lib/ui";
import { When } from "./When";

/** Saves this farmer page on the phone. Without signal, the copy opens and this says when it was made. Put it in a grid: the quiet note goes last. */
export function SavedCopy({ madeAt, paths }: { madeAt: number; paths: string[] }) {
  const { t, i18n } = useTranslation();
  const [kept, setKept] = useState(false);
  const list = paths.join(" ");
  useEffect(() => {
    const page = document.documentElement;
    // After a refresh the page is new, but the mark of the copy it started from is still there.
    if (page.dataset.saved !== String(madeAt)) delete page.dataset.saved;
    // The copy is in the language it was saved in. The farmer may have changed it since.
    const chosen = /(?:^|; )lang=(hi|en)/.exec(document.cookie)?.[1];
    if (page.dataset.saved && chosen && chosen !== i18n.language) {
      page.lang = chosen;
      void i18n.changeLanguage(chosen);
    }
    const reload = () => page.dataset.saved && location.reload();
    window.addEventListener("online", reload);
    // Waits a little, because changing the language also loads the page again.
    const timer = setTimeout(async () => {
      if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
      try {
        await navigator.serviceWorker.ready;
        await saveFarmerPages(list.split(" "));
        setKept(true);
      } catch {
        // No signal, or no space. An older copy stays.
      }
    }, 800);
    return () => {
      window.removeEventListener("online", reload);
      clearTimeout(timer);
    };
  }, [madeAt, list, i18n, i18n.language]);
  return (
    <div data-made-at={madeAt} className="contents print:hidden">
      <div role="status" className="saved-only rounded-xl border border-gold bg-gold-50 px-4 py-3 text-gold-700">
        <p className="flex items-start gap-3 font-semibold">
          <CloudOff aria-hidden className="mt-0.5 size-6 shrink-0" />
          <span>{t("saved.copy")} <When at={new Date(madeAt).toISOString()} /></span>
        </p>
        <p className="mt-1 text-base">{t("saved.mayChange")}</p>
        <button type="button" className={`${ui.secondary} mt-3`} onClick={() => location.reload()}>{t("saved.refresh")}</button>
      </div>
      {kept && <p className="live-only order-last flex items-center gap-2 text-sm text-muted"><Smartphone aria-hidden className="size-4 shrink-0" />{t("saved.kept")}</p>}
    </div>
  );
}
