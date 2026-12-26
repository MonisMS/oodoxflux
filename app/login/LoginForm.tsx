"use client";
import Image from "next/image";
import { CloudRain, Eye, EyeOff, Leaf, ListOrdered, LockKeyhole, ReceiptText, ShieldCheck, Sprout, UserRound } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentProps, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { InstallButton } from "@/components/InstallApp";
import { LanguageToggle } from "@/components/LanguageToggle";
import { LogoMark } from "@/components/Logo";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { loginSchema } from "@/shared/schemas/auth";
import { DemoLogin } from "./DemoLogin";

/** What the app does, along the foot of the photo. */
const WHY = [["queue", ListOrdered], ["replan", CloudRain], ["bills", ReceiptText]] as const;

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

  const [first, ...rest] = t("app.name").split(" ");
  return (
    <main className="grid min-h-dvh max-lg:grid-rows-[auto_1fr] lg:grid-cols-2">
      <section className="relative isolate m-3 flex min-h-60 flex-col overflow-hidden rounded-3xl border border-line p-6 pt-14 lg:sticky lg:top-4 lg:m-4 lg:min-h-[calc(100dvh-2rem)] lg:self-start lg:rounded-[2rem] lg:p-9 xl:p-12">
        <Image src="/login-rows.webp" alt="" fill sizes="(min-width: 1024px) 50vw, 100vw" preload className="-z-10 object-cover object-[50%_45%] lg:object-center" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-2/5 bg-linear-to-t from-[#101c0ccc] to-transparent max-lg:hidden" />
        <span aria-hidden className="mb-5 grid size-14 place-items-center rounded-full bg-[#f6f8d8] text-brand-700 max-lg:hidden"><Sprout size={26} strokeWidth={1.7} /></span>
        <p className="max-w-[13ch] font-serif text-[1.75rem] lg:max-w-[11ch] leading-[1.150] font-semibold tracking-tight text-brand-800 lg:text-[3.250rem] [html:lang(hi)_&]:max-w-[14ch] [html:lang(hi)_&]:leading-[1.350]">{t("auth.headline")}</p>
        <span aria-hidden className="mt-4 h-[3px] w-14 rounded-full bg-leaf lg:mt-6" />
        <p className="mt-5 mb-6 max-w-xs text-[1.0625rem] text-[#3d4636] max-lg:hidden">{t("auth.tagline")}</p>
        <ul className="mt-auto grid grid-cols-3 divide-x divide-white/20 rounded-2xl border border-white/10 bg-[#16240fbf] py-5 text-center text-white backdrop-blur-sm max-lg:hidden">
          {WHY.map(([key, Icon]) => (
            <li key={key} className="grid content-start justify-items-center gap-1 px-3">
              <Icon size={28} strokeWidth={1.5} aria-hidden className="mb-1 text-[#9ccb6b]" />
              <strong className="font-semibold">{t(`auth.why.${key}`)}</strong>
              <span className="text-sm text-white/80">{t(`auth.why.${key}Note`)}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="absolute top-6 right-6 z-10 rounded-lg border border-line bg-surface/90 lg:right-8 [&_button]:text-ink">
        <LanguageToggle />
      </div>
      <div className="flex justify-center px-6 py-7 lg:items-center lg:px-10 lg:py-8">
        <div className="grid w-full max-w-md content-start gap-5">
          <div className="grid justify-items-center text-center">
            <LogoMark className="size-14 lg:size-[4.250rem]" />
            <p className="mt-2.5 font-serif text-[1.750rem] leading-tight font-semibold tracking-tight lg:text-[2.125rem]">{first} <span className="text-leaf">{rest.join(" ")}</span></p>
            <span aria-hidden className="mt-3 h-[3px] w-12 rounded-full bg-leaf" />
            <h1 className="mt-5 text-2xl text-brand-800">{t("auth.welcome")}</h1>
            <p className="text-muted">{t("auth.subtitle")}</p>
          </div>
          <form className="login-form grid gap-3.5" noValidate onSubmit={send}>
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
                  className="absolute top-0 right-1 grid size-[3.25rem] place-items-center text-muted"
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
              <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">
                {problem}
              </p>
            )}
            <button type="submit" className="relative mt-1 inline-flex min-h-[3.25rem] items-center justify-center rounded-xl bg-[#263d21] px-4 text-base font-semibold text-white hover:bg-brand-600 disabled:opacity-55" disabled={busy}>
              {t(busy ? "auth.wait" : "auth.signIn")}
              <Leaf size={20} strokeWidth={1.6} aria-hidden className="absolute right-5" />
            </button>
          </form>
          {demo && <DemoLogin />}
          <p className="text-center">
            <Link href="/queue" className="inline-flex min-h-11 items-center font-semibold text-leaf hover:underline">
              {t("auth.seeQueue")}
            </Link>
          </p>
          <InstallButton />
          <div className="relative flex items-center gap-4 overflow-hidden rounded-2xl bg-[#f1f3e6] px-5 py-3.5">
            <ShieldCheck size={30} strokeWidth={1.6} aria-hidden className="shrink-0 text-brand-700" />
            <p className="pr-12 text-sm text-muted"><strong className="block font-semibold text-ink">{t("auth.safe")}</strong>{t("auth.safeNote")}</p>
            <Sprout size={92} strokeWidth={0.9} aria-hidden className="absolute -right-3 -bottom-4 text-[#c9d6b5]" />
          </div>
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
    <div className="grid gap-1.5">
      <label htmlFor={input.name} className="text-[0.9375rem] font-medium">{label}</label>
      <div className="relative">
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-4 flex items-center gap-3 text-muted">
          {input.name === "phone" ? <><UserRound size={20} /> +91</> : <LockKeyhole size={20} />}
        </span>
        <input
          id={input.name}
          placeholder=" "
          {...input}
          className={`${ui.input} min-h-[3.25rem]! rounded-xl! ${input.name === "phone" ? "pl-[5.25rem]!" : "pr-14! pl-12! not-placeholder-shown:tracking-[0.2em]"}`}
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
