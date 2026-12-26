"use client";
import Link from "next/link";
import { useState, type ComponentProps, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/LanguageToggle";
import { Logo } from "@/components/Logo";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { loginSchema } from "@/shared/schemas/auth";

export function LoginForm() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const checked = loginSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    setProblem("");
    setFields({});
    if (!checked.success) {
      setFields(Object.fromEntries(checked.error.issues.map((issue) => [issue.path.join("."), issue.message])));
      return;
    }
    setBusy(true);
    try {
      const { home } = await call<{ home: string }>("/api/auth/login", { body: checked.data });
      window.location.assign(home);
    } catch (error) {
      setBusy(false);
      if (!(error instanceof ApiError)) throw error;
      setFields(error.fields);
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
    }
  }

  const field = (name: string) => ({ name, error: fields[name] && t(fields[name]) });

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className={`${ui.card} w-full max-w-md p-6 sm:p-8`}>
        <div className="flex items-center justify-between gap-3">
          <Logo />
          <LanguageToggle />
        </div>
        <h1 className="mt-8 text-3xl font-bold">{t("auth.title")}</h1>
        <p className="mt-1 text-muted">{t("auth.subtitle")}</p>
        <form className="mt-6 grid gap-4" noValidate onSubmit={send}>
          <Field {...field("phone")} label={t("auth.phone")} type="tel" inputMode="numeric" maxLength={10} autoComplete="username" />
          <Field {...field("pin")} label={t("auth.pin")} type="password" inputMode="numeric" autoComplete="current-password" />
          {problem && (
            <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
              {problem}
            </p>
          )}
          <button type="submit" className={ui.primary} disabled={busy}>
            {t(busy ? "auth.wait" : "auth.signIn")}
          </button>
        </form>
        <p className="mt-5 text-center text-sm">
          <Link href="/queue" className="text-brand-700 underline">
            {t("auth.seeQueue")}
          </Link>
        </p>
      </div>
    </main>
  );
}

function Field({ label, error, ...input }: { label: string; error?: string } & ComponentProps<"input">) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      <input {...input} className={ui.input} aria-invalid={Boolean(error)} />
      {error && <span className="text-danger">{error}</span>}
    </label>
  );
}
