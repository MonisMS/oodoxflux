"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Badge, Empty, Face, Section, type Tone, Paged } from "@/components/kit";
import { call } from "@/lib/api-client";
import { timeText } from "@/shared/dates";
import type { DaySchedule } from "@/shared/schemas/board";
import { useName } from "./board/parts";
import { Problem, useErrorText } from "./khata/parts";

const MACHINE = { working: "bg-gold text-[#3b2503]", booked: "bg-brand-600 text-white", free: "bg-brand-100 text-brand-800", broken: "bg-clay text-white" };
const TONE: Record<string, Tone> = { in_progress: "warn", completed: "good" };

/** Today's jobs in order of time. The board shows the same day with every machine. */
export function TodayJobs({ today }: { today: string }) {
  const { t, i18n } = useTranslation();
  const name = useName();
  const errorText = useErrorText();
  const day = useQuery({ queryKey: ["board", "day", today], queryFn: () => call<DaySchedule>(`/api/schedule?date=${today}`), refetchInterval: 30_000 });
  const code = new Map(day.data?.machines.map((machine) => [machine.id, machine.code]));
  // A tractor and its rotavator are two blocks of one job.
  const jobs = new Map<number, { start: number; end: number; machines: string[]; block: DaySchedule["machineBlocks"][number] }>();
  for (const block of day.data?.machineBlocks ?? []) {
    if (block.bookingId === null || block.kind !== "job") continue;
    const start = Date.parse(block.startsAt) + block.travelMinutes * 60_000;
    const job = jobs.get(block.bookingId);
    const machine = code.get(block.machineId) ?? "";
    if (job) job.machines.push(machine);
    else jobs.set(block.bookingId, { start, end: Date.parse(block.endsAt), machines: [machine], block });
  }
  const list = [...jobs.values()].sort((a, b) => a.start - b.start);
  const time = (at: number) => timeText(new Date(at), i18n.language);
  const now = day.dataUpdatedAt;
  const machines = (day.data?.machines ?? []).map((machine) => {
    const blocks = day.data!.machineBlocks.filter((block) => block.machineId === machine.id && block.status !== "completed");
    const look: keyof typeof MACHINE = machine.status === "under_repair" ? "broken"
      : blocks.some((block) => block.status === "in_progress") ? "working"
        : blocks.some((block) => Date.parse(block.endsAt) > now) ? "booked" : "free";
    return { ...machine, look };
  });
  return (
    <div className="grid content-start gap-10">
    <Section title={t("home.schedule")} actions={<Link href="/office/board" className="inline-flex items-center text-sm font-semibold text-brand-700 pointer-coarse:min-h-11 hover:underline">{t("home.openBoard")}</Link>}>
      <Problem text={day.isError ? errorText(day.error) : undefined} />
      {day.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
      {day.data && list.length === 0 && <Empty>{t("home.noJobs")}</Empty>}
      {list.length > 0 && (
        <Paged rows={list}>{(page) => (
          <table className="data">
            <thead>
              <tr>
                <th>{t("home.farmer")}</th>
                <th>{t("home.time")}</th>
                <th>{t("home.work")}</th>
                <th>{t("home.state")}</th>
              </tr>
            </thead>
            <tbody>
              {page.map(({ block, start, end, machines }) => {
                const status = block.status === "in_progress" || block.status === "completed" ? block.status : "scheduled";
                return (
                  <tr key={block.bookingId}>
                    <td>
                      <span className="flex items-center gap-3">
                        <Face name={block.farmerName ?? ""} />
                        <span>
                          <span className="block font-medium">{block.farmerName}</span>
                          <span className="block text-sm text-muted">{name(block.villageName, block.villageNameHi)}</span>
                        </span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap">{time(start)} – {time(end)}</td>
                    <td>{name(block.serviceName, block.serviceNameHi)}<span className="block text-sm text-muted">{machines.sort().reverse().join(" + ")}</span></td>
                    <td className="end"><Badge tone={TONE[status] ?? "neutral"}>{t(`board.look.${status}`)}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}</Paged>
      )}
    </Section>
    {machines.length > 0 && (
      <Section
        title={t("home.machinesNow")}
        actions={
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            {(Object.keys(MACHINE) as (keyof typeof MACHINE)[]).map((look) => (
              <li key={look} className="flex items-center gap-1.5">
                <span aria-hidden className={`size-3 rounded-sm ${MACHINE[look]}`} /> {t(`home.machine.${look}`)} <strong className="font-semibold text-ink">{machines.filter((machine) => machine.look === look).length}</strong>
              </li>
            ))}
          </ul>
        }
      >
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-2">
          {machines.map((machine) => (
            <li key={machine.id} title={`${machine.type}: ${t(`home.machine.${machine.look}`)}`} className={`rounded-lg py-2.5 text-center text-sm font-semibold ${MACHINE[machine.look]}`}>
              {machine.code}<span className="sr-only"> {t(`home.machine.${machine.look}`)}</span>
            </li>
          ))}
        </ul>
      </Section>
    )}
    </div>
  );
}
