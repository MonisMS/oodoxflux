"use client";
import { CloudRain, Wrench, UserRoundMinus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Notice, PageHeader, Section, Segments, Paged } from "@/components/kit";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { machineType } from "@/lib/machine-text";
import { ui } from "@/lib/ui";
import { replanPreviewSchema, type ReplanApply, type ReplanEvent, type ReplanJob, type ReplanResult } from "@/shared/schemas/replan";

const CAUSES = [
  { value: "rain", icon: CloudRain },
  { value: "breakdown", icon: Wrench },
  { value: "leave", icon: UserRoundMinus },
] as const;
type Action = "move" | "queue" | "keep";
const ERRORS: Record<string, string> = { villageIds: "errVillages", machineId: "errMachine", operatorId: "errOperator", note: "errNote", endsAt: "errTime", startsAt: "errTime" };

export function ReplanScreen({ villages, machines, operators, from, to, broken, breakdowns, recent }: {
  /** Fills the form for a machine that broke in a field. */
  broken: { machineId: string; note: string } | undefined;
  villages: { id: number; name: string; nameHi: string | null }[];
  machines: { id: number; code: string; type: string }[];
  operators: { id: number; name: string }[];
  from: string;
  to: string;
  /** Shown above and beside the form. */
  breakdowns: ReactNode;
  recent: ReactNode;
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
  const chosen = (action: Action) => Object.values(actions).filter((each) => each === action).length;
  const alert = problem && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">{problem}</p>;

  return (
    <div className="grid gap-8">
      <PageHeader title={t("replan.title")} note={t("replan.intro")} />
      {done && (
        <Notice tone="good" role="status">
          {t("replan.done", { moved: count("moved"), queued: count("queued") })}
          {count("failed") > 0 && ` ${t("replan.changed", { count: count("failed") })}`}{" "}
          <Link href="/office/messages" className="font-semibold underline underline-offset-2">{t("replan.send")}</Link>
        </Notice>
      )}
      {!preview && breakdowns}

      {!preview ? (
        <div className="grid items-start gap-10 xl:grid-cols-[minmax(0,1fr)_22rem] xl:gap-14">
          <form className="grid max-w-2xl gap-6" noValidate onSubmit={see}>
            <div>
              <Segments label={t("replan.title")} value={cause} items={CAUSES.map(({ value, icon }) => ({ value, icon, label: t(`replan.cause.${value}`) }))}
                onSelect={(next) => { setCause(next); setErrors({}); }} />
            </div>

            {cause === "rain" && (
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium">
                  {t("replan.villages")}{form.villageIds.length > 0 && <span className="font-normal text-muted"> ({form.villageIds.length})</span>}
                </legend>
                <div className="grid grid-cols-2 gap-x-4 overflow-y-auto border-y border-line py-2 max-sm:max-h-72 sm:grid-cols-4">
                  {villages.map((v) => (
                    <label key={v.id} className="flex min-h-8 items-center gap-2.5 text-sm pointer-coarse:min-h-11 has-checked:font-medium">
                      <input name="choice" type="checkbox" className="size-4 shrink-0 pointer-coarse:size-5" checked={form.villageIds.includes(v.id)}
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
                <select name="machineId" className={ui.input} value={form.machineId} onChange={(e) => set({ machineId: e.target.value })}>
                  <option value="">{t("replan.choose")}</option>
                  {machines.map((m) => <option key={m.id} value={m.id}>{`${m.code} (${machineType(t, m.type)})`}</option>)}
                </select>
              </Field>
            )}
            {cause === "leave" && (
              <Field label={t("replan.operator")} error={errors.operatorId}>
                <select name="operatorId" className={ui.input} value={form.operatorId} onChange={(e) => set({ operatorId: e.target.value })}>
                  <option value="">{t("replan.choose")}</option>
                  {operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("replan.from")}>
                <input name="from" type="datetime-local" className={ui.input} value={form.from} onChange={(e) => set({ from: e.target.value })} />
              </Field>
              <Field label={t("replan.to")} error={errors.endsAt ?? errors.startsAt}>
                <input name="to" type="datetime-local" className={ui.input} value={form.to} onChange={(e) => set({ to: e.target.value })} />
              </Field>
            </div>
            <Field label={t(cause === "breakdown" ? "replan.wrong" : "replan.note")} error={errors.note}>
              <input name="note" autoComplete="off" className={ui.input} maxLength={300} value={form.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
            {alert}
            <button type="submit" className={`${ui.primary} sm:justify-self-start`} disabled={busy}>{t(busy ? "replan.working" : "replan.preview")}</button>
          </form>
          {recent}
        </div>
      ) : (
        <Section title={preview.jobs.length > 0 && t("replan.found", { count: preview.jobs.length })}>
          <div className="grid gap-5">
            {preview.jobs.length === 0 && <Empty>{t("replan.none")}</Empty>}
            {preview.jobs.length > 0 && (
              <Paged rows={preview.jobs}>{(page) => (
                <table className="data">
                  <thead>
                    <tr>
                      <th>{t("home.farmer")}</th>
                      <th>{t("auth.phone")}</th>
                      <th>{t("replan.old")}</th>
                      <th>{t("replan.new")}</th>
                      <th className="md:w-52">{t("replan.action")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {page.map((job) => (
                      <tr key={job.bookingId}>
                        <td>
                          <span className="block font-medium">{job.farmerName}</span>
                          <span className="block text-sm text-muted">{`#${job.bookingId} · ${(i18n.language === "hi" && job.serviceNameHi) || job.serviceName} · ${(i18n.language === "hi" && job.villageNameHi) || job.villageName}`}</span>
                        </td>
                        <td><a className="inline-flex items-center whitespace-nowrap underline-offset-2 hover:underline max-md:underline pointer-coarse:min-h-11" href={`tel:+91${job.farmerPhone}`}>{job.farmerPhone}</a></td>
                        <td data-label={t("replan.old")} className="text-muted"><Time at={job.old.startsAt} who={[...job.old.machines, job.old.operator]} /></td>
                        {job.new ? (
                          <td data-label={t("replan.new")}>
                            <Time at={job.new.startsAt} who={[...job.new.machines, job.new.operator]} strong extra={job.new.startsAt === job.old.startsAt ? t("replan.sameTime") : undefined} />
                          </td>
                        ) : (
                          <td className="text-gold-700!">{t("replan.noSlot")}</td>
                        )}
                        <td className="max-md:pt-2!">
                          <select name="actions" aria-label={t("replan.action")} className={ui.input} value={actions[job.bookingId]} onChange={(e) => setActions((old) => ({ ...old, [job.bookingId]: e.target.value as Action }))}>
                            {job.new && <option value="move">{t("replan.move")}</option>}
                            <option value="queue">{t("replan.queue")}</option>
                            {preview.event.cause === "rain" && <option value="keep">{t("replan.keep")}</option>}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
            {alert}
            {preview.jobs.length > 0 && (
              <p className="font-medium" role="status">
                {(["move", "queue", "keep"] as const).filter((action) => chosen(action) > 0).map((action) => t(`replan.sum.${action}`, { count: chosen(action) })).join(" · ")}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
              <button type="button" className={ui.primary} disabled={busy} onClick={approve}>{t(busy ? "replan.working" : "replan.approve")}</button>
              <button type="button" className={ui.secondary} disabled={busy} onClick={() => { setPreview(null); setProblem(""); }}>{t("replan.back")}</button>
              <p className="flex-[1_1_20rem] text-sm text-muted">{t("replan.after")}</p>
            </div>
          </div>
        </Section>
      )}
    </div>
  );
}

function Time({ at, who, strong, extra }: { at: string; who: (string | null)[]; strong?: boolean; extra?: string | undefined }) {
  return (
    <>
      <span className={strong ? "font-medium text-brand-700" : ""}><When at={at} />{extra && ` (${extra})`}</span>
      <span className="block text-sm text-muted">{who.filter(Boolean).join(", ")}</span>
    </>
  );
}
const Problem = ({ text }: { text: string | undefined }) => text ? <span role="alert" className="text-sm text-danger">{text}</span> : null;
function Field({ label, error, children }: { label: string; error?: string | undefined; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}{children}<Problem text={error} /></label>;
}
