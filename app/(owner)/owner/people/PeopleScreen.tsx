"use client";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Problem, useErrorText } from "@/app/(office)/office/khata/parts";
import { Field } from "@/components/Field";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { rupees } from "@/shared/money";
import { ROLES } from "@/shared/roles";
import type { Person } from "@/shared/schemas/people";

const KEY = "people";
const pinInput = { type: "password", inputMode: "numeric", autoComplete: "new-password", maxLength: 12, className: ui.input } as const;

export function PeopleScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const people = useQuery({ queryKey: [KEY], queryFn: () => call<Person[]>("/api/people") });
  const [adding, setAdding] = useState(false);
  return (
    <div className="grid grid-cols-1 gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("menu.people")}</h1>
          <p className="mt-1 text-muted">{t("people.intro")}</p>
        </div>
        <button type="button" className={ui.primary} aria-expanded={adding} onClick={() => setAdding(!adding)}>{t("people.add")}</button>
      </header>
      {adding && <AddPerson close={() => setAdding(false)} />}
      <Problem text={people.isError ? errorText(people.error) : undefined} />
      {people.isPending && <p>{t("jobs.loading")}</p>}
      {people.data && <ul className={`${ui.card} divide-y divide-line px-4`}>{people.data.map((person) => <PersonLine key={person.id} person={person} />)}</ul>}
    </div>
  );
}

function AddPerson({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const [role, setRole] = useState<Person["role"]>("operator");
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value !== ""));
    void run(() => call("/api/people", { body }), close);
  }
  return (
    <form className={`${ui.card} grid gap-4 p-4 sm:grid-cols-2`} noValidate onSubmit={send}>
      <Field label={t("people.name")} error={errorOf("fullName")}><input name="fullName" className={ui.input} maxLength={100} /></Field>
      <Field label={t("auth.phone")} error={errorOf("phone")}><input name="phone" type="tel" inputMode="numeric" maxLength={10} className={ui.input} /></Field>
      <Field label={t("people.role")} error={errorOf("role")}>
        <select name="role" className={ui.input} value={role} onChange={(event) => setRole(event.target.value as Person["role"])}>
          {ROLES.map((one) => <option key={one} value={one}>{t(`people.roles.${one}`)}</option>)}
        </select>
      </Field>
      {role === "operator" && <Field label={t("people.wage")} error={errorOf("wage")}><input name="wage" inputMode="decimal" className={ui.input} /></Field>}
      <Field label={t("people.pin")} error={errorOf("pin")}><input name="pin" {...pinInput} /></Field>
      <div className="grid gap-3 sm:col-span-2">
        <Problem text={problem} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={ui.primary} disabled={busy}>{t(busy ? "auth.wait" : "people.save")}</button>
          <button type="button" className={ui.secondary} disabled={busy} onClick={close}>{t("jobs.farmer.cancel")}</button>
        </div>
      </div>
    </form>
  );
}

function PersonLine({ person }: { person: Person }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const [pinOpen, setPinOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const router = useRouter();
  const change = (body: object, done?: () => void) => void run(() => call(`/api/people/${person.id}`, { body }), done);
  function savePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    change({ change: "pin", pin: new FormData(event.currentTarget).get("pin") }, () => {
      setPinOpen(false);
      setSaved(true);
      // A new PIN signs that login out everywhere, this one too.
      if (person.isMe) router.replace("/login");
    });
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className={person.isActive ? "" : "text-muted"}>
          <strong>{person.fullName}</strong>{person.isMe && ` (${t("people.me")})`}
          <span className="block text-sm text-muted">
            {t(`people.roles.${person.role}`)} · {person.phone}{person.wage && ` · ${t("people.perHour", { wage: rupees(person.wage) })}`}{!person.isActive && ` · ${t("people.closed")}`}
          </span>
        </span>
        <span className="flex flex-wrap gap-2">
          {person.isActive && <button type="button" className={ui.secondary} aria-expanded={pinOpen} disabled={busy} onClick={() => { setSaved(false); setPinOpen(!pinOpen); }}>{t("people.newPin")}</button>}
          {!person.isMe && person.isActive && (
            <button type="button" className={`${ui.secondary} text-danger`} disabled={busy}
              onClick={() => window.confirm(t("people.closeSure", { name: person.fullName })) && change({ change: "close" })}>{t("people.close")}</button>
          )}
          {!person.isActive && <button type="button" className={ui.secondary} disabled={busy} onClick={() => change({ change: "open" })}>{t("people.open")}</button>}
        </span>
      </div>
      {pinOpen && (
        <form className="mt-3 flex flex-wrap items-end gap-3" noValidate onSubmit={savePin}>
          <Field label={t("people.pin")} error={errorOf("pin")}><input name="pin" {...pinInput} /></Field>
          <button type="submit" className={ui.primary} disabled={busy}>{t(busy ? "auth.wait" : "people.savePin")}</button>
        </form>
      )}
      {saved && <p role="status" className="mt-2 text-sm font-medium text-brand-700">{t("people.pinSaved")}</p>}
      <Problem text={problem} />
    </li>
  );
}
