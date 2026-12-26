"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { useEffect, useState, type ReactNode } from "react";
import { I18nextProvider, initReactI18next } from "react-i18next";
import en from "@/locales/en.json";
import hi from "@/locales/hi.json";

export function Providers({ language, children }: { language: "hi" | "en"; children: ReactNode }) {
  const [queries] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }));
  const [i18n] = useState(() => {
    const instance = createInstance();
    void instance.use(initReactI18next).init({
      lng: language,
      fallbackLng: "en",
      resources: { en: { translation: en }, hi: { translation: hi } },
      interpolation: { escapeValue: false },
      initAsync: false,
    });
    return instance;
  });
  // When a form comes back with mistakes, go to the first wrong field.
  useEffect(() => {
    const watch = new MutationObserver((changes) => {
      const wrong = changes.map((change) => change.target as HTMLElement).find((field) => field.getAttribute("aria-invalid") === "true");
      const typing = document.activeElement?.matches("input, select, textarea");
      if (wrong && !typing) (wrong.closest("form")?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? wrong).focus();
    });
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-invalid"] });
    return () => watch.disconnect();
  }, []);
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queries}>{children}</QueryClientProvider>
    </I18nextProvider>
  );
}
