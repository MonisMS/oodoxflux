"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { Notice } from "@/components/kit";
import { reasonLines } from "@/lib/machine-text";
import { ui } from "@/lib/ui";
import { fromIndia, indiaDay, indiaHour, timeText } from "@/shared/dates";
import type { Availability, BoardBooking } from "@/shared/schemas/board";
import type { Nearby } from "@/shared/schemas/plan";
import { Problem, useErrorText } from "../khata/parts";
import { When } from "@/components/When";
import { addDays, REFRESH, useBoardAction, useName } from "./parts";

const FIRST = 6;
const LAST = 20;
const STARTS = Array.from({ length: (LAST - FIRST) * 2 }, (_, i) => FIRST + i / 2);
const HOURS = Array.from({ length: 24 }, (_, i) => (i + 1) / 2);

/** The day asked for at 9 am, or the next half hour if that has passed. */
function firstChoice(day: string) {
  const now = Date.now();
  const today = indiaDay(now);
  if (day > today) return { day, start: 9 };
  const next = Math.max(Math.ceil(indiaHour(now) * 2 + 0.2) / 2, FIRST);
  return next < LAST - 1 ? { day: today, start: next } : { day: addDays(today, 1), start: 9 };
}

/** Gives a booking a day, time, machines and operator. Used for a waiting farmer and for moving a job. */
export function SlotForm({ bookingId, serviceId, villageId, crop, day: askedDay, hours: askedHours, now, button, onDone, onClose }: {
  bookingId: number; serviceId: number; villageId: number; crop?: string | null; day: string; hours: number;
  /** What the job has now, when it is moved: it is left out when free machines are looked up. */
  now?: Pick<BoardBooking, "machines" | "operator" | "startsAt">;
  button: string; onDone: (day: string) => void; onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const { busy, problem, run } = useBoardAction();
  const [{ day, start }, setWhen] = useState(() => {
    // A job that is moved starts from the time it has, so changing only the operator keeps the time.
    const at = now?.startsAt ? new Date(now.startsAt) : null;
    return at && at.getTime() > Date.now() && STARTS.includes(indiaHour(at)) ? { day: indiaDay(at), start: indiaHour(at) } : firstChoice(askedDay);
  });
  const [hours, setHours] = useState(Math.min(Math.max(askedHours, 0.5), 12));
  const [machines, setMachines] = useState<Record<string, number[]>>(() => {
    const byType: Record<string, number[]> = {};
    for (const m of now?.machines ?? []) (byType[m.typeName] ??= []).push(m.id);
    return byType;
  });
  const [operator, setOperator] = useState(now?.operator?.id ?? null);
  const [nearIds, setNearIds] = useState<number[]>([]);
  const startsAt = day ? fromIndia(day, start).toISOString() : "";
  const free = useQuery({
    queryKey: ["board", "free", serviceId, villageId, startsAt, hours, now ? bookingId : null],
    queryFn: () =>
      call<Availability>(
        `/api/availability?${new URLSearchParams({
          serviceId: String(serviceId),
          villageId: String(villageId),
          startsAt,
          hours: String(hours),
          ...(now ? { excludeBookingId: String(bookingId) } : {}),
        })}`,
      ),
    enabled: startsAt !== "",
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH,
  });
  // Only for a waiting farmer: a job being moved would find itself. It is a hint, and the queue order stays as it is.
  const near = useQuery({
    queryKey: ["board", "near", serviceId, villageId, askedDay, hours, crop ?? null],
    queryFn: () =>
      call<Nearby[]>(
        `/api/nearby?${new URLSearchParams({
          serviceId: String(serviceId),
          villageId: String(villageId),
          day: askedDay,
          hours: String(hours),
          ...(crop ? { crop } : {}),
        })}`,
      ),
    enabled: now === undefined,
  });
  const placeName = useName();
  const typeName = (name: string) => t(`board.type.${name.toLowerCase().replaceAll(" ", "_")}`, name);
  const needs = (free.data?.needs ?? []).map((need) => {
    // The hours of the job being moved still count against its own machine, so it can look short of them.
    const kept = (now?.machines ?? []).filter((m) => m.typeName === need.name && need.busy.some((b) => b.code === m.code && b.why === "hours"));
    return { ...need, options: [...need.options.map((o) => ({ id: o.machineId, code: o.code, label: t("board.slot.drive", { code: o.code, n: o.travelMinutes }) })), ...kept.map((m) => ({ id: m.id, code: m.code, label: t("board.slot.now", { name: m.code }) }))] };
  });
  const busyMachines = needs.flatMap((need) => need.busy.filter((m) => !need.options.some((o) => o.code === m.code)));
  const operators = (free.data?.operators ?? []).map((o) => ({ id: o.operatorId, label: o.name }));
  // Someone else may take a chosen machine while this form is open.
  const slotsByNeed = new Map<string, (number | null)[]>();
  const chosen: number[] = [];
  for (const need of needs) {
    const raw =
      need.name in machines
        ? (machines[need.name] ?? [])
        : need.options.filter((o) => nearIds.includes(o.id)).map((o) => o.id);
    const valid = new Set(need.options.map((o) => o.id));
    const usedInNeed = new Set<number>();
    const slots: (number | null)[] = [];
    for (let i = 0; i < need.quantity; i += 1) {
      const id = raw[i];
      if (id !== undefined && valid.has(id) && !usedInNeed.has(id)) {
        slots.push(id);
        usedInNeed.add(id);
        chosen.push(id);
      } else {
        slots.push(null);
      }
    }
    slotsByNeed.set(need.name, slots);
  }
  const chosenOperator = operators.some((o) => o.id === operator) ? operator : null;
  const missing = [...needs.filter((need) => need.options.length < need.quantity).map((need) => t("board.slot.noMachine", { type: typeName(need.name) })), ...(free.data && operators.length === 0 ? [t("board.slot.noOperator")] : [])];
  const timeHelps = !needs.some((need) => need.options.length < need.quantity && need.busy.every((m) => m.why === "overdue" || m.why === "repair"));
  const tooLate = start + hours > LAST;
  const pick = free.data?.pick;

  /** Fills in the time and the machine that is already close. Staff still press save. */
  function use(hint: Nearby) {
    const at = new Date(hint.startsAt);
    setWhen({ day: indiaDay(at), start: indiaHour(at) });
    setNearIds(hint.machineIds);
    setOperator(hint.operatorId);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    const slot = { startsAt, hours, ...(chosen.length > 0 && { machineIds: chosen }), ...(chosenOperator !== null && { operatorId: chosenOperator }) };
    if (await run(() => call(`/api/bookings/${bookingId}/reschedule`, { body: { slot } }))) onDone(day);
  }
  return (
    <form className="@container grid gap-5" noValidate onSubmit={(event) => void save(event)}>
      {near.data?.map((hint) => (
        <Notice key={hint.startsAt + hint.code} tone="good">
          <span className="flex-[1_1_13rem]">
            <strong className="block font-semibold">{t("near.title", { code: hint.code, village: placeName(hint.villageName, hint.villageNameHi) })}</strong>
            {t(hint.travelMinutes === 0 ? "near.same" : "near.why", { n: hint.travelMinutes, depot: hint.fromDepotMinutes })} <When at={hint.startsAt} />
          </span>
          <button type="button" className={ui.secondary} onClick={() => use(hint)}>{t("near.use")}</button>
        </Notice>
      ))}
      <div className="grid grid-cols-2 gap-4 @lg:grid-cols-3">
        <Labelled label={t("board.slot.day")} className="@max-lg:col-span-2">
          <input type="date" name="day" className={ui.input} value={day} min={indiaDay(new Date())} onChange={(event) => setWhen({ day: event.target.value, start })} />
        </Labelled>
        <Labelled label={t("board.slot.start")}>
          <select name="start" className={ui.input} value={start} onChange={(event) => setWhen({ day, start: Number(event.target.value) })}>
            {STARTS.map((hour) => <option key={hour} value={hour}>{timeText(fromIndia("2026-01-01", hour), i18n.language)}</option>)}
          </select>
        </Labelled>
        <Labelled label={t("board.slot.hours")}>
          <select name="hours" className={ui.input} value={hours} onChange={(event) => setHours(Number(event.target.value))}>
            {HOURS.map((n) => <option key={n} value={n}>{t("board.slot.hoursValue", { n })}</option>)}
          </select>
        </Labelled>
      </div>
      <Problem text={tooLate ? t("board.slot.tooLate") : free.isError ? errorText(free.error) : undefined} />
      {free.data && !tooLate && (
        <div className={free.isPlaceholderData ? "opacity-60" : ""}>
          {missing.length > 0 ? (
            <Notice tone="warn" role="status">{missing.join(" ")} {timeHelps && t("board.slot.tryOther")}</Notice>
          ) : (
            <div className="grid gap-4 @sm:grid-cols-2 @lg:grid-cols-3 @sm:@max-lg:[&>:last-child:nth-child(odd)]:col-span-2">
              {needs.flatMap((need) => {
                const slots = slotsByNeed.get(need.name) ?? [];
                return slots.map((selectedId, slotIndex) => {
                  const otherSelected = new Set(slots.filter((id, i): id is number => id !== null && i !== slotIndex));
                  const slotOptions = need.options.filter((o) => !otherSelected.has(o.id));
                  const label = need.quantity === 1
                    ? t("board.slot.free", { type: typeName(need.name), n: need.options.length })
                    : t("board.slot.free", { type: `${typeName(need.name)} #${slotIndex + 1}`, n: need.options.length });
                  return (
                    <Labelled key={`${need.name}-${slotIndex}`} label={label}>
                      <select
                        name={need.quantity > 1 ? `${need.name}-${slotIndex}` : need.name}
                        className={ui.input}
                        value={selectedId ?? ""}
                        onChange={(event) => {
                          const prev = machines[need.name] ?? [];
                          const next = Array.from({ length: need.quantity }, (_, i) => (i === slotIndex ? Number(event.target.value) || 0 : prev[i] ?? 0));
                          setMachines({ ...machines, [need.name]: next });
                        }}
                      >
                        <option value="">{t("board.slot.nearest")}</option>
                        {slotOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                      </select>
                    </Labelled>
                  );
                });
              })}
              <Labelled label={t("board.slot.free", { type: t("board.operators"), n: operators.length })}>
                <select name="operator" className={ui.input} value={chosenOperator ?? ""} onChange={(event) => setOperator(Number(event.target.value) || null)}>
                  <option value="">{t("board.slot.anyone")}</option>
                  {operators.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              </Labelled>
            </div>
          )}
          {busyMachines.length > 0 && (
            <div className="mt-3 text-sm text-muted">
              <p className="font-medium">{t("board.why.title")}</p>
              <ul>{reasonLines(t, busyMachines).map((line) => <li key={line}>{line}</li>)}</ul>
            </div>
          )}
          {pick && chosen.length === 0 && chosenOperator === null && (
            <p className="mt-3 text-sm text-muted">
              {t("board.slot.pick", {
                machines: pick.machines.map((m) => m.code).join(" + "), time: timeText(new Date(pick.departure), i18n.language),
                operator: free.data.operators.find((o) => o.operatorId === pick.operatorId)?.name ?? "",
              })}
            </p>
          )}
        </div>
      )}
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.primary} disabled={busy || tooLate || !free.data || missing.length > 0}>{busy ? t("auth.wait") : button}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onClose}>{t("jobs.farmer.cancel")}</button>
      </div>
    </form>
  );
}

const Labelled = ({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) => (
  <label className={`grid content-start gap-1.5 text-sm font-medium ${className}`}>{label}{children}</label>
);
