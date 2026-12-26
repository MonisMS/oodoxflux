"use client";
import Image from "next/image";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentProps, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { InstallButton } from "@/components/InstallApp";
import { LanguageToggle } from "@/components/LanguageToggle";
import { Logo } from "@/components/Logo";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { loginSchema } from "@/shared/schemas/auth";
import { DemoLogin } from "./DemoLogin";

/** Ten digits as "98765 43210". Also takes a pasted or autofilled number with +91 or 0 in front. */
function phoneText(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.length > 10) digits = digits.replace(/^(?:0|91)/, "");
  digits = digits.slice(0, 10);
  return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}

export function LoginForm({ demo }: { demo: boolean }) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const phone = phoneText(String(data.get("phone"))).replace(" ", "");
    const checked = loginSchema.safeParse({ phone, pin: data.get("pin") });
    setProblem("");
    setFields({});
    if (!checked.success) {
      setFields(Object.fromEntries(checked.error.issues.map((issue) => [issue.path.join("."), issue.message])));
      form.querySelector<HTMLInputElement>(`[name="${String(checked.error.issues[0].path[0])}"]`)?.focus();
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

  const clear = (name: string) => {
    setProblem("");
    setFields((now) => ({ ...now, [name]: "" }));
  };
  const field = (name: string) => ({ name, error: fields[name] && t(fields[name]) });

  // Laid out like shadcn/ui's login-02 block, with the photo on the left fading into the page.
  return (
    <main className="relative grid min-h-dvh bg-[#fffefa] max-lg:grid-rows-[auto_1fr] lg:grid-cols-2">
      <div className="login-photo relative h-[20dvh] min-h-32 lg:absolute lg:inset-y-0 lg:left-0 lg:h-auto lg:w-[60%]">
        <Image
          src="/login-field.webp"
          alt=""
          fill
          sizes="(min-width: 1024px) 60vw, 100vw"
          preload
          className="object-cover object-[50%_72%]"
        />
      </div>
      <div className="absolute right-4 top-4 z-10 lg:right-8 lg:top-8">
        <LanguageToggle />
      </div>
      <div className="relative flex justify-center px-6 pb-4 lg:col-start-2 lg:items-center lg:py-6">
        <div className="grid w-full max-w-sm content-start gap-5">
          <div className="grid justify-items-center gap-1.5 text-center">
            <Logo />
            <h1 className="mt-4 text-2xl font-bold">{t("auth.title")}</h1>
            <p className="text-muted">{t("auth.subtitle")}</p>
          </div>
          <form className="grid gap-4" noValidate onSubmit={send}>
            <Field
              {...field("phone")}
              label={t("auth.phone")}
              type="tel"
              inputMode="numeric"
              onChange={(event) => {
                clear("phone");
                const input = event.currentTarget;
                // Only while typing at the end, so fixing a digit in the middle doesn't move the cursor.
                if (input.selectionStart === input.value.length) input.value = phoneText(input.value);
              }}
              onBlur={(event) => {
                event.currentTarget.value = phoneText(event.currentTarget.value);
              }}
              autoComplete="username"
            />
            <Field
              {...field("pin")}
              onChange={() => clear("pin")}
              label={t("auth.pin")}
              type={visible ? "text" : "password"}
              suffix={
                <button
                  type="button"
                  className="absolute right-0 top-0 grid size-12 place-items-center"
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
              {t(busy ? "auth.wait" : "auth.signIn")}
            </button>
          </form>
          {demo && <DemoLogin />}
          <p className="text-center">
            <Link href="/queue" className="inline-flex min-h-11 items-center font-medium text-brand-700 underline underline-offset-4">
              {t("auth.seeQueue")}
            </Link>
          </p>
          <InstallButton />
        </div>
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
    <div className="grid gap-2">
      <label htmlFor={input.name} className="text-[0.9375rem] font-medium">{label}</label>
      <div className="relative">
        {input.name === "phone" && (
          <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
            +91
          </span>
        )}
        <input
          id={input.name}
          placeholder=" "
          {...input}
          className={`${ui.input} ${input.name === "phone" ? "pl-12!" : "pr-12! not-placeholder-shown:tracking-[0.2em]"}`}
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
