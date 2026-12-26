"use client";
import Image from "next/image";
import { ArrowRight, CircleCheck, CloudRain, Eye, EyeOff, ListOrdered, LoaderCircle, LockKeyhole, ReceiptText, Sprout, Phone } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentProps, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { InstallButton } from "@/components/InstallApp";
import { LanguageToggle } from "@/components/LanguageToggle";
import { LogoMark } from "@/components/Logo";
import { ApiError, call } from "@/lib/api-client";
import { useNavigationBusy } from "@/lib/useNavigationBusy";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { loginSchema, phoneSchema } from "@/shared/schemas/auth";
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
  const [phoneValid, setPhoneValid] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useNavigationBusy();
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

  return (
    <main className="login-page relative grid min-h-dvh max-lg:grid-rows-[auto_1fr] lg:grid-cols-2">
      <section className="relative isolate flex flex-col px-5 pt-3 pb-16 lg:sticky lg:top-0 lg:min-h-dvh lg:self-start lg:overflow-hidden lg:p-9 xl:p-12">
        {/* On a phone the photo runs on behind the top of the card and fades out there. */}
        <div aria-hidden className="absolute inset-x-0 top-0 -bottom-28 -z-10 [mask-image:linear-gradient(to_bottom,black_calc(100%-8rem),transparent)] lg:bottom-0 lg:opacity-90 lg:[mask-image:linear-gradient(to_right,black_70%,transparent)]">
          <Image src="/login-rows.webp" alt="" fill sizes="(min-width: 1024px) 50vw, 100vw" preload className="object-cover object-[50%_70%] md:object-[50%_60%] lg:object-center" />
        </div>
        <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-2/5 [mask-image:linear-gradient(to_right,black_70%,transparent)] bg-linear-to-t from-[#101c0ccc] to-transparent max-lg:hidden" />
        <span aria-hidden className="mb-5 grid size-14 place-items-center rounded-full bg-[#f6f8d8] text-brand-700 max-lg:hidden"><Sprout size={26} strokeWidth={1.7} /></span>
        <Brand className="min-h-11 lg:hidden" />
        <p className="mt-5 font-serif text-[clamp(1.75rem,9vw,2.25rem)] leading-[1.1] font-semibold tracking-tight whitespace-pre-line text-brand-800 lg:mt-0 lg:max-w-[11ch] lg:text-[3.250rem] lg:leading-[1.150] lg:whitespace-normal [html:lang(hi)_&]:leading-[1.350] lg:[html:lang(hi)_&]:max-w-[14ch]">{t("auth.headline").replace(", ", ",\n")}</p>
        <p className="mt-2 text-base font-medium text-[#3d4636] lg:hidden">{t("auth.taglineShort")}</p>
        <span aria-hidden className="mt-6 h-[3px] w-14 rounded-full bg-leaf max-lg:hidden" />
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
      <div className="login-actions absolute top-3 right-4 z-10 flex items-center gap-2 lg:right-8">
        <InstallButton compact />
        <div className="rounded-lg border border-line bg-surface [&_button]:text-ink">
          <LanguageToggle />
        </div>
      </div>
      <div className="login-panel relative flex flex-col items-center px-4 pb-2 lg:justify-center lg:px-8 lg:pt-16">
        <Card className="w-full max-w-[27rem] gap-5 rounded-3xl border-[#dce3d4] bg-white px-5 py-6 shadow-[0_5px_0_#e4ebdb,0_16px_36px_rgba(38,61,33,0.08)] sm:px-8">
          <CardHeader className="justify-items-center gap-1 px-0 text-center">
            <Brand className="mb-2 max-lg:hidden" />
            <h1 className="text-3xl text-brand-800">{t("auth.welcome")}</h1>
            <CardDescription className="text-base">{t("auth.subtitle")}</CardDescription>
          </CardHeader>
          <form className="login-form grid gap-4" noValidate onSubmit={send}>
            <Field
              {...field("phone")}
              label={t("auth.phone")}
              type="tel"
              suffix={phoneValid && !fields.phone && (
                <CircleCheck aria-hidden className="pointer-events-none absolute top-1/2 right-4 size-5 -translate-y-1/2 text-brand-600" />
              )}
              inputMode="numeric"
              onChange={(event) => {
                clear("phone");
                const input = event.currentTarget;
                // Only while typing at the end, so fixing a digit in the middle doesn't move the cursor.
                if (input.selectionStart === input.value.length) input.value = phoneText(input.value);
                setPhoneValid(phoneSchema.safeParse(input.value.replace(" ", "")).success);
              }}
              onBlur={(event) => {
                event.currentTarget.value = phoneText(event.currentTarget.value);
                setPhoneValid(phoneSchema.safeParse(event.currentTarget.value.replace(" ", "")).success);
              }}
              autoComplete="username"
            />
            <Field
              {...field("pin")}
              onChange={() => clear("pin")}
              label={t("auth.pin")}
              type={visible ? "text" : "password"}
              suffix={
                <Button variant="ghost" size="icon-lg"
                  type="button"
                  className="absolute top-1/2 right-1 size-11 -translate-y-1/2 rounded-lg text-muted hover:text-brand-700"
                  aria-label={t(visible ? "design.hide" : "design.show")}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff size={20} /> : <Eye size={20} />}
                </Button>
              }
              inputMode="numeric"
              autoComplete="current-password"
            />
            {problem && (
              <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">
                {problem}
              </p>
            )}
            <Button type="submit" size="lg" className="mt-1 h-12 rounded-xl bg-brand-700 text-base font-semibold shadow-[0_3px_0_#172c12] hover:bg-brand-600 active:shadow-none motion-safe:active:translate-y-[3px] motion-reduce:transition-none" disabled={busy} aria-busy={busy}>
              {t(busy ? "auth.wait" : "auth.signIn")}
              {busy ? <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" /> : <ArrowRight aria-hidden data-login-icon="signin" className="size-5" />}
            </Button>
          </form>
          {demo && <DemoLogin />}
        </Card>
        <p className="mt-2 text-center">
          <Link href="/queue" className="inline-flex min-h-11 items-center font-semibold text-leaf hover:underline">
            {t("auth.seeQueue")}
          </Link>
        </p>
      </div>
    </main>
  );
}

/** Logo and name: over the photo on phones, in the card on wider screens. */
function Brand({ className }: { className: string }) {
  const { t } = useTranslation();
  const [first, ...rest] = t("app.name").split(" ");
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <LogoMark className="size-9" />
      <p className="font-serif text-lg leading-[1.15] font-semibold tracking-tight text-brand-800 lg:text-xl lg:leading-normal">{first} <span className="text-leaf max-lg:block max-lg:text-brand-700">{rest.join(" ")}</span></p>
    </div>
  );
}

function Field({
  label,
  error,
  suffix,
  ...input
}: { suffix?: React.ReactNode; label: string; error?: string } & ComponentProps<"input">) {
  return (
    <div className="group grid gap-2">
      <Label htmlFor={input.name} className="text-[0.9375rem] font-semibold text-brand-800 group-focus-within:text-brand-600">{label}</Label>
      <div className="relative">
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2 z-10 flex items-center gap-2 text-brand-700">
          <span className="grid size-8 place-items-center rounded-lg bg-brand-50 group-focus-within:bg-brand-700 group-focus-within:text-white motion-safe:transition-colors">
            {input.name === "phone" ? <Phone size={17} /> : <LockKeyhole size={17} />}
          </span>
          {input.name === "phone" && <span className="border-r border-line-strong pr-2 font-medium text-ink">+91</span>}
        </span>
        <Input
          id={input.name}
          placeholder=" "
          {...input}
          className={`h-12 rounded-xl border-line-strong bg-[#fafbf7] text-ink shadow-none focus:border-brand-600 focus:bg-white focus:ring-4 focus:ring-brand-100 focus-visible:ring-4 focus-visible:ring-brand-100 aria-invalid:focus:ring-danger-50 md:text-base ${input.name === "phone" ? "pr-10 pl-24" : "pr-14 pl-12 not-placeholder-shown:tracking-[0.2em]"}`}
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
