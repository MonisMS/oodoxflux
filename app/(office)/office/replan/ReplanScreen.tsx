"use client";
import { CloudRain, Wrench, UserRoundMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { replanPreviewSchema, type ReplanApply, type ReplanEvent, type ReplanJob, type ReplanResult } from "@/shared/schemas/replan";

const CAUSES = ["rain", "breakdown", "leave"] as const;
type Action = "move" | "queue" | "keep";
const ERRORS: Record<string, string> = { villageIds: "errVillages", machineId: "errMachine", operatorId: "errOperator", note: "errNote", endsAt: "errTime", startsAt: "errTime" };

export function ReplanScreen({ villages, machines, operators, from, to, broken }: {
  /** Fills the form for a machine that broke in a field. */
  broken: { machineId: string; note: string } | undefined;
  villages: { id: number; name: string; nameHi: string | null }[];
  machines: { id: number; code: string; type: string }[];
  operators: { id: number; name: string }[];
  from: string;
  to: string;
}) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [cause, setCause] = useState<ReplanEvent["cause"]>(broken ? "breakdown" : "rain");
  const [form, setForm] = useState({ villageIds: [] as number[], machineId: broken?.machineId ?? "", operatorId: "", note: broken?.note ?? "", from, to });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ key: string; event: ReplanEvent; jobs: ReplanJob[] } | null>(null);
  const [actions, setActions] = useState<Record<number, Action>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState<ReplanResult | null>(null);
  const set = (change: Partial<typeof form>) => setForm((old) => ({ ...old, ...change }));

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try {
      await work();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
    } finally {
      setBusy(false);
    }
  }

  function see(event: FormEvent) {
    event.preventDefault();
    setDone(null);
    const checked = replanPreviewSchema.safeParse({
      cause, villageIds: form.villageIds, machineId: form.machineId, operatorId: form.operatorId,
      note: form.note.trim() || undefined, startsAt: `${form.from}:00+05:30`, endsAt: `${form.to}:00+05:30`,
    });
    setErrors(checked.success ? {} : Object.fromEntries(checked.error.issues.map((i) => [String(i.path[0]), t(`replan.${ERRORS[String(i.path[0])] ?? "errTime"}`)])));
    if (!checked.success) return;
    void run(async () => {
      const jobs = await call<ReplanJob[]>("/api/replans/preview", { body: checked.data });
      setPreview({ key: crypto.randomUUID(), event: checked.data, jobs });
      setActions(Object.fromEntries(jobs.map((job) => [job.bookingId, job.new ? "move" : "queue"])));
    });
  }

  const approve = () =>
    run(async () => {
      const items: ReplanApply["items"] = preview!.jobs.map((job) => {
        const base = { bookingId: job.bookingId, oldStartsAt: job.old.startsAt };
        const action = actions[job.bookingId]!;
        return action === "move" && job.new
          ? { ...base, action, startsAt: job.new.startsAt, machineIds: job.new.machineIds, operatorId: job.new.operatorId }
          : { ...base, action: action === "keep" ? "keep" : "queue" };
      });
      setDone(await call<ReplanResult>("/api/replans", { body: { key: preview!.key, event: preview!.event, items } }));
      setPreview(null);
      set({ villageIds: [], machineId: "", operatorId: "", note: "" });
      router.refresh();
    });

  const count = (result: string) => done!.items.filter((item) => item.result === result).length;
  const alert = problem && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">{problem}</p>;

  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h1 className="text-2xl font-bold">{t("replan.title")}</h1>
      <p className="mt-1 text-muted">{t("replan.intro")}</p>
      {done && (
        <p role="status" className="mt-4 rounded-xl bg-brand-50 p-3 font-medium">
          {t("replan.done", { moved: count("moved"), queued: count("queued") })}
          {count("failed") > 0 && ` ${t("replan.changed", { count: count("failed") })}`}
        </p>
      )}

      {!preview ? (
        <form className="mt-5 grid gap-5" noValidate onSubmit={see}>
          <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label={t("replan.title")}>
            {CAUSES.map((c) => (
              <button key={c} type="button" aria-pressed={cause === c} onClick={() => { setCause(c); setErrors({}); }}
                className={`flex min-h-16 items-center justify-center gap-3 rounded-xl border px-3 font-medium ${cause === c ? "border-brand-600 bg-brand-100" : "border-line bg-surface hover:bg-brand-50"}`}>
                {c==="rain"?<CloudRain/>:c==="breakdown"?<Wrench/>:<UserRoundMinus/>} {t(`replan.cause.${c}`)}
              </button>
            ))}
          </div>

          {cause === "rain" && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">{t("replan.villages")}</legend>
              <div className="grid max-h-64 grid-cols-2 gap-x-3 overflow-y-auto rounded-xl border border-line p-3 sm:grid-cols-4">
                {villages.map((v) => (
                  <label key={v.id} className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" className="size-5 shrink-0 accent-brand-600" checked={form.villageIds.includes(v.id)}
                      onChange={(e) => set({ villageIds: e.target.checked ? [...form.villageIds, v.id] : form.villageIds.filter((id) => id !== v.id) })} />
                    {(i18n.language === "hi" && v.nameHi) || v.name}
                  </label>
                ))}
              </div>
              <Problem text={errors.villageIds} />
            </fieldset>
          )}
          {cause === "breakdown" && (
            <Field label={t("replan.machine")} error={errors.machineId}>
              <select className={ui.input} value={form.machineId} onChange={(e) => set({ machineId: e.target.value })}>
                <option value="">{t("replan.choose")}</option>
                {machines.map((m) => <option key={m.id} value={m.id}>{`${m.code} (${m.type})`}</option>)}
              </select>
            </Field>
          )}
          {cause === "leave" && (
            <Field label={t("replan.operator")} error={errors.operatorId}>
              <select className={ui.input} value={form.operatorId} onChange={(e) => set({ operatorId: e.target.value })}>
                <option value="">{t("replan.choose")}</option>
                {operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("replan.from")}>
              <input type="datetime-local" className={ui.input} value={form.from} onChange={(e) => set({ from: e.target.value })} />
            </Field>
            <Field label={t("replan.to")} error={errors.endsAt ?? errors.startsAt}>
              <input type="datetime-local" className={ui.input} value={form.to} onChange={(e) => set({ to: e.target.value })} />
            </Field>
          </div>
          <Field label={t(cause === "breakdown" ? "replan.wrong" : "replan.note")} error={errors.note}>
            <input className={ui.input} maxLength={300} value={form.note} onChange={(e) => set({ note: e.target.value })} />
          </Field>
          {alert}
          <button type="submit" className={`${ui.primary} sm:justify-self-start`} disabled={busy}>{t(busy ? "replan.working" : "replan.preview")}</button>
        </form>
      ) : (
        <div className="mt-5 grid gap-4">
          <p className="font-semibold">{preview.jobs.length === 0 ? t("replan.none") : t("replan.found", { count: preview.jobs.length })}</p>
          <ul className="grid gap-3">
            {preview.jobs.map((job) => (
              <li key={job.bookingId} className="grid gap-3 rounded-xl border border-line p-4 lg:grid-cols-[1.2fr_1fr_1fr_13rem] lg:items-center">
                <div>
                  <p className="font-semibold">{job.farmerName}</p>
                  <p className="text-sm text-muted">
                    {`#${job.bookingId} · ${(i18n.language === "hi" && job.serviceNameHi) || job.serviceName} · ${(i18n.language === "hi" && job.villageNameHi) || job.villageName}`}
                  </p>
                  <a className="inline-flex min-h-11 items-center text-sm text-brand-700 underline" href={`tel:+91${job.farmerPhone}`}>{job.farmerPhone}</a>
                </div>
                <Time label={t("replan.old")} at={job.old.startsAt} who={[...job.old.machines, job.old.operator]} />
                {job.new ? (
                  <Time label={t("replan.new")} at={job.new.startsAt} who={[...job.new.machines, job.new.operator]} strong
                    extra={job.new.startsAt === job.old.startsAt ? t("replan.sameTime") : undefined} />
                ) : (
                  <p className="rounded-lg bg-gold-50 p-2 text-sm text-gold-700">{t("replan.noSlot")}</p>
                )}
                <label className="grid gap-1 text-sm font-medium">
                  {t("replan.action")}
                  <select className={ui.input} value={actions[job.bookingId]} onChange={(e) => setActions((old) => ({ ...old, [job.bookingId]: e.target.value as Action }))}>
                    {job.new && <option value="move">{t("replan.move")}</option>}
                    <option value="queue">{t("replan.queue")}</option>
                    {preview.event.cause === "rain" && <option value="keep">{t("replan.keep")}</option>}
                  </select>
                </label>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">{t("replan.after")}</p>
          {alert}
          <div className="flex flex-wrap gap-3">
            <button type="button" className={ui.primary} disabled={busy} onClick={approve}>{t(busy ? "replan.working" : "replan.approve")}</button>
            <button type="button" className={ui.secondary} disabled={busy} onClick={() => { setPreview(null); setProblem(""); }}>{t("replan.back")}</button>
          </div>
        </div>
      )}
    </section>
  );
}

function Time({ label, at, who, strong, extra }: { label: string; at: string; who: (string | null)[]; strong?: boolean; extra?: string | undefined }) {
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <p className={strong ? "font-semibold text-brand-700" : ""}><When at={at} />{extra && ` (${extra})`}</p>
      <p className="text-sm text-muted">{who.filter(Boolean).join(", ")}</p>
    </div>
  );
}
const Problem = ({ text }: { text: string | undefined }) => text ? <span role="alert" className="text-sm text-danger">{text}</span> : null;
function Field({ label, error, children }: { label: string; error?: string | undefined; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}{children}<Problem text={error} /></label>;
}
