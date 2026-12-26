"use client";
import Link from "next/link";
import { useState, type ComponentProps, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { LanguageToggle } from "@/components/LanguageToggle";
import { Logo } from "@/components/Logo";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { loginSchema, signUpSchema } from "@/shared/schemas/auth";

interface Village {
  id: number;
  name: string;
  name_hi: string | null;
}

export function LoginForms({ villages }: { villages: Village[] }) {
  const { t, i18n } = useTranslation();
  const [isNew, setNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = { ...Object.fromEntries(new FormData(event.currentTarget)), language: i18n.language };
    const schema: z.ZodType = isNew ? signUpSchema : loginSchema;
    const checked = schema.safeParse(values);
    setProblem("");
    setFields({});
    if (!checked.success) {
      setFields(Object.fromEntries(checked.error.issues.map((issue) => [issue.path.join("."), issue.message]).reverse()));
      return;
    }
    setBusy(true);
    try {
      const { home } = await call<{ home: string }>(isNew ? "/api/auth/sign-up" : "/api/auth/login", { body: checked.data });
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
        <h1 className="mt-8 text-3xl font-bold">{t(isNew ? "auth.signUpTitle" : "auth.title")}</h1>
        <p className="mt-1 text-muted">{t(isNew ? "auth.signUpSubtitle" : "auth.subtitle")}</p>
        {/* A new key empties the boxes when switching between the two forms. */}
        <form key={String(isNew)} className="mt-6 grid gap-4" noValidate onSubmit={send}>
          {isNew && <Field {...field("fullName")} label={t("auth.name")} autoComplete="name" />}
          <Field {...field("phone")} label={t("auth.phone")} type="tel" inputMode="numeric" maxLength={10} autoComplete="username" />
          {isNew && (
            <label className="grid gap-1.5 text-sm font-medium">
              {t("auth.village")}
              <select name="villageId" defaultValue="" className={ui.input} aria-invalid={Boolean(fields.villageId)}>
                <option value="">{t("auth.chooseVillage")}</option>
                {villages.map((village) => (
                  <option key={village.id} value={village.id}>
                    {(i18n.language === "hi" && village.name_hi) || village.name}
                  </option>
                ))}
              </select>
              {fields.villageId && <span className="text-danger">{t(fields.villageId)}</span>}
            </label>
          )}
          <Field
            {...field("pin")}
            label={t(isNew ? "auth.newPin" : "auth.pin")}
            type="password"
            inputMode="numeric"
            autoComplete={isNew ? "new-password" : "current-password"}
          />
          {problem && (
            <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
              {problem}
            </p>
          )}
          <button type="submit" className={ui.primary} disabled={busy}>
            {t(busy ? "auth.wait" : isNew ? "auth.signUp" : "auth.signIn")}
          </button>
        </form>
        <p className="mt-5 text-center text-sm text-muted">
          {t(isNew ? "auth.haveAccount" : "auth.newFarmer")}{" "}
          <button
            type="button"
            className="min-h-11 px-1 font-semibold text-brand-700 underline"
            onClick={() => {
              setNew(!isNew);
              setFields({});
              setProblem("");
            }}
          >
            {t(isNew ? "auth.signIn" : "auth.signUp")}
          </button>
        </p>
        <p className="text-center text-sm">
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
