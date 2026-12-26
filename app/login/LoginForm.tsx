"use client";
import Image from "next/image";
import { ArrowRight, Eye, EyeOff, ListOrdered, LockKeyhole, Phone } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentProps, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/LanguageToggle";
import { Logo } from "@/components/Logo";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { loginSchema } from "@/shared/schemas/auth";
import { DemoLogin } from "./DemoLogin";

export function LoginForm({ demo }: { demo: boolean }) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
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
    <main className="welcome">
      <div className="landscape">
        <Image
          src="/dharti-fields.webp"
          alt=""
          fill
          sizes="(min-width: 900px) 50vw, 100vw"
          preload
          className="object-cover"
        />
        <p>{t("app.tagline")}</p>
      </div>
      <div className="signin">
        <div className="flex items-center justify-between gap-3">
          <Logo />
          <LanguageToggle />
        </div>
        <h1 className="mt-7 text-4xl font-bold">{t("auth.title")}</h1>
        <p className="mt-2 text-muted">{t("auth.subtitle")}</p>
        <form className="mt-6 grid gap-4" noValidate onSubmit={send}>
          <Field
            {...field("phone")}
            label={t("auth.phone")}
            type="tel"
            inputMode="numeric"
            maxLength={10}
            autoComplete="username"
          />
          <Field
            {...field("pin")}
            label={t("auth.pin")}
            type={visible ? "text" : "password"}
            suffix={
              <button
                type="button"
                className="absolute right-0 top-0 grid size-13 place-items-center"
                aria-label={t(visible ? "design.hide" : "design.show")}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            }
            inputMode="numeric"
            autoComplete="current-password"
          />
          {problem && (
            <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
              {problem}
            </p>
          )}
          <button type="submit" className={ui.primary} disabled={busy}>
            {t(busy ? "auth.wait" : "auth.signIn")} <ArrowRight size={20} />
          </button>
        </form>
        {demo && <DemoLogin />}
        <p className="mt-6 border-t border-line pt-4 text-center">
          <Link
            href="/queue"
            className="inline-flex min-h-12 items-center gap-2 font-semibold text-brand-700 hover:underline"
          >
            <ListOrdered size={21} /> {t("auth.seeQueue")}
          </Link>
        </p>
      </div>
    </main>
  );
}

function Field({
  label,
  error,
  suffix,
  ...input
}: { suffix?: React.ReactNode; label: string; error?: string } & ComponentProps<"input">) {
  return (
    <div className="grid gap-1.5 font-medium">
      <label htmlFor={input.name}>{label}</label>
      <div className="relative">
        <span className="absolute left-4 top-4 text-muted">
          {input.name === "phone" ? <Phone size={19} /> : <LockKeyhole size={19} />}
        </span>
        <input
          id={input.name}
          {...input}
          className={`${ui.input} min-h-13 px-12!`}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? input.name + "-error" : undefined}
        />
        {suffix}
      </div>
      {error && (
        <span role="alert" id={input.name + "-error"} className="text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
