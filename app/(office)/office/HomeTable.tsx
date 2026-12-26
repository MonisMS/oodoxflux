"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDate } from "@/components/CalendarDate";
import { Badge, Empty, Face, Section, Paged, type Tone } from "@/components/kit";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { call } from "@/lib/api-client";
import { timeText } from "@/shared/dates";
import type { DaySchedule, QueueRow } from "@/shared/schemas/board";
import { LATE_START_MINUTES } from "@/shared/schemas/office";
import type { VillageRainSummary } from "@/shared/schemas/rain";
import { BookingDialog } from "./board/BookingDialog";
import { useName } from "./board/parts";
import { useDay, workStart } from "./day";
import { Problem, useErrorText } from "./khata/parts";

const STATES = ["in_progress", "scheduled", "completed"] as const;
/** "jobs" is every job of today. The others show the late ones, one state of them, or another list. */
export const HOME_VIEWS = ["jobs", "late", ...STATES, "waiting", "villages"] as const;
export type HomeView = (typeof HOME_VIEWS)[number];
const PAGE = 6;
const TONE: Record<(typeof STATES)[number], Tone> = { in_progress: "warn", scheduled: "neutral", completed: "good" };

function jobsOf(day: DaySchedule, now: number) {
  const operators = new Map(day.operators.map((operator) => [operator.id, operator.name]));
  const operatorOf = new Map(day.operatorBlocks.map((block) => [block.bookingId, operators.get(block.operatorId)]));
  const code = new Map(day.machines.map((machine) => [machine.id, machine.code]));
  // A tractor and its rotavator are two blocks of one job.
  const jobs = new Map<number, { state: (typeof STATES)[number]; start: number; end: number; late: boolean; operator: string | undefined; machines: string[]; block: DaySchedule["machineBlocks"][number] }>();
  for (const block of day.machineBlocks) {
    if (block.bookingId === null || block.kind !== "job") continue;
    const machine = code.get(block.machineId) ?? "";
    const job = jobs.get(block.bookingId);
    if (job) job.machines.push(machine);
    else {
      const state = STATES.find((each) => each === block.status) ?? "scheduled";
      const [start, end] = [workStart(block), Date.parse(block.endsAt)];
      const late = (state === "in_progress" && end < now) || (state === "scheduled" && start + LATE_START_MINUTES * 60_000 < now);
      jobs.set(block.bookingId, { state, start, end, late, operator: operatorOf.get(block.bookingId), machines: [machine], block });
    }
  }
  // Late work first. What is still to do comes next, so finished work never fills the first page.
  return [...jobs.values()].sort((a, b) => Number(b.late) - Number(a.late) || STATES.indexOf(a.state) - STATES.indexOf(b.state) || a.start - b.start);
}

/** The one table on the office home. The cards above it and its own list both choose what it shows. */
export function HomeTable({ today, villages, view, onView }: { today: string; villages: VillageRainSummary[]; view: HomeView; onView: (view: HomeView) => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const day = useDay(today);
  const queue = useQuery({ queryKey: ["board", "queue", "home"], queryFn: () => call<QueueRow[]>("/api/queue"), refetchInterval: 30_000, enabled: view === "waiting" });
  const jobs = day.data ? jobsOf(day.data, day.dataUpdatedAt) : [];
  const only = (each: HomeView) => (each === "jobs" ? jobs : jobs.filter((job) => (each === "late" ? job.late : job.state === each)));
  const count = (each: HomeView) => (day.data ? ` (${only(each).length})` : "");
  const source = view === "waiting" ? queue : view === "villages" ? null : day;
  const link = view === "waiting" ? { href: "/office/board?view=queue", label: t("home.openQueue") } : view === "villages" ? { href: "/office/rain", label: t("home.openRain") } : { href: "/office/board", label: t("home.openBoard") };
  return (
    <Section
      title={t(view === "waiting" ? "home.waitingTitle" : view === "villages" ? "home.villagesTitle" : "home.schedule")}
      actions={<Link href={link.href} className="inline-flex items-center text-sm font-semibold text-brand-700 pointer-coarse:min-h-11 hover:underline">{link.label}</Link>}
    >
      <div id="home-table" className="mb-3 scroll-mt-4">
        <Select value={view} onValueChange={(next) => onView(next as HomeView)}>
          <SelectTrigger aria-label={t("home.show")} className="min-w-56 bg-surface pointer-coarse:h-11!"><SelectValue /></SelectTrigger>
          <SelectContent position="popper" align="start">
            <SelectGroup>
              <SelectLabel>{t("home.schedule")}</SelectLabel>
              <SelectItem value="jobs">{t("home.view.jobs")}{count("jobs")}</SelectItem>
              <SelectItem value="late">{t("home.view.late")}{count("late")}</SelectItem>
              {STATES.map((state) => <SelectItem key={state} value={state}>{t(`home.view.${state}`)}{count(state)}</SelectItem>)}
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>{t("home.otherLists")}</SelectLabel>
              <SelectItem value="waiting">{t("home.waitingTitle")}</SelectItem>
              <SelectItem value="villages">{t("home.villagesTitle")}</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {view === "waiting" && <p className="mb-3 text-sm text-muted">{t("board.queue.help")}</p>}
      <Problem text={source?.isError ? errorText(source.error) : undefined} />
      {source?.isPending && <p role="status" className="text-muted">{t("jobs.loading")}</p>}
      {view === "waiting" ? queue.data && <Waiting rows={queue.data} />
        : view === "villages" ? <Villages rows={villages} />
          : day.data && <Jobs key={view} rows={only(view)} none={t(view === "jobs" ? "home.noJobs" : "home.noneLikeThis")} />}
    </Section>
  );
}

/** The name opens its whole row: a window for a job, or the farmer's page. */
function Person({ name, note, onOpen, href }: { name: string; note: string; onOpen?: () => void; href?: string }) {
  return (
    <span className="flex items-center gap-3">
      <Face name={name} />
      <span>{onOpen ? <button type="button" aria-haspopup="dialog" className="whole block text-left font-medium" onClick={onOpen}>{name}</button> : <Link href={href ?? ""} className="whole block font-medium">{name}</Link>}<span className="block text-sm text-muted">{note}</span></span>
    </span>
  );
}
function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  const { t } = useTranslation();
  return <table className="data"><thead><tr>{heads.map((head) => <th key={head}>{t(head)}</th>)}</tr></thead><tbody>{children}</tbody></table>;
}

function Jobs({ rows, none }: { rows: ReturnType<typeof jobsOf>; none: string }) {
  const { t, i18n } = useTranslation();
  const name = useName();
  const queries = useQueryClient();
  const [open, setOpen] = useState<number | null>(null);
  const time = (at: number) => timeText(new Date(at), i18n.language);
  const close = () => { setOpen(null); void queries.invalidateQueries({ queryKey: ["board"] }); };
  if (rows.length === 0) return <Empty>{none}</Empty>;
  return (
    <>
    <Paged rows={rows} size={PAGE}>{(page) => (
      <Table heads={["home.farmer", "home.time", "home.work", "home.state"]}>
        {page.map(({ block, state, start, end, late, operator, machines }) => (
          <tr key={block.bookingId} className="linked">
            <td><Person onOpen={() => setOpen(block.bookingId)} name={block.farmerName ?? ""} note={name(block.villageName, block.villageNameHi)} /></td>
            <td className="whitespace-nowrap">{time(start)} – {time(end)}{operator && <span className="text-sm text-muted md:block"><span className="md:hidden"> · </span>{operator}</span>}</td>
            <td>{name(block.serviceName, block.serviceNameHi)}<span className="text-sm text-muted md:block"><span className="md:hidden"> · </span>{[...machines].sort().reverse().join(" + ")}</span></td>
            <td className="end"><Badge tone={late ? "bad" : TONE[state]}>{t(late ? `home.late.${state}` : `board.look.${state}`)}</Badge></td>
          </tr>
        ))}
      </Table>
    )}</Paged>
    {open !== null && <BookingDialog key={open} id={open} onClose={close} onMoved={close} />}
    </>
  );
}

function Waiting({ rows }: { rows: QueueRow[] }) {
  const { t } = useTranslation();
  const name = useName();
  // Moved up first, then whoever asked first.
  const sorted = [...rows].sort((a, b) => b.priority - a.priority || Date.parse(a.queuedAt) - Date.parse(b.queuedAt));
  if (rows.length === 0) return <Empty>{t("board.queue.empty")}</Empty>;
  return (
    <Paged rows={sorted} size={PAGE}>{(page) => (
      <Table heads={["home.farmer", "board.queue.wants", "home.work", "home.place"]}>
        {page.map((row) => (
          <tr key={row.bookingId} className="linked">
            <td><Person href={`/office/farmers/${row.farmerId}`} name={row.farmerName} note={name(row.villageName, row.villageNameHi)} /></td>
            <td className="whitespace-nowrap"><CalendarDate day={row.preferredDate} /></td>
            <td>{name(row.serviceName, row.serviceNameHi)}<span className="block text-sm text-muted">{Number(row.quantity)} {t(`khata.unit.${row.unit}`)}</span></td>
            <td className="end"><Badge tone="info">#{row.position}</Badge></td>
          </tr>
        ))}
      </Table>
    )}</Paged>
  );
}

function Villages({ rows }: { rows: VillageRainSummary[] }) {
  const { t } = useTranslation();
  const name = useName();
  const sorted = [...rows].sort((a, b) => b.totalMm - a.totalMm);
  return (
    <Paged rows={sorted} size={PAGE}>{(page) => (
      <Table heads={["home.village", "home.rainSoFar", "home.state"]}>
        {page.map((village) => (
          <tr key={village.villageId}>
            <td><span className="block font-medium">{name(village.villageName, village.villageNameHi)}</span><span className="block text-sm text-muted">{village.districtName}</span></td>
            <td className="whitespace-nowrap">{t("home.rainOf", { mm: village.totalMm, target: village.targetMm })}</td>
            <td className="end"><Badge tone={village.readyForSowing ? "good" : "warn"}>{t(village.readyForSowing ? "home.villageReady" : "home.villageWaits")}</Badge></td>
          </tr>
        ))}
      </Table>
    )}</Paged>
  );
}
