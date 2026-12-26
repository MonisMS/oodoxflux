"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, Phone } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Section, Segments, Sheet } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { call } from "@/lib/api-client";
import { timeText } from "@/shared/dates";
import type { BoardBlock, DaySchedule } from "@/shared/schemas/board";
import type { MachineBoard } from "@/shared/schemas/machines";
import { useName } from "./board/parts";
import { useDay } from "./day";

const DOT = { free: "bg-emerald-500", working: "bg-gold", booked: "bg-brand-600", broken: "bg-destructive", leave: "bg-destructive" };
type Look = keyof typeof DOT;
const LOOKS = { machines: ["free", "working", "booked", "broken"], operators: ["free", "working", "booked", "leave"] } as const satisfies Record<string, readonly Look[]>;
type Who = keyof typeof LOOKS;
/** The work a free machine can be booked for. A tractor goes out with a rotavator. */
const WORK: Record<string, string> = { tractor: "tractor_rotavator", rotavator: "tractor_rotavator", seed_drill: "seed_drill", combine_harvester: "combine_harvester", straw_reaper: "straw_reaper" };

/** What it does now, or next. */
function lookAt(all: BoardBlock[], now: number): { look: Look; block: BoardBlock | undefined } {
  const blocks = all.filter((block) => block.status !== "completed");
  const running = blocks.find((block) => block.status === "in_progress");
  const away = blocks.find((block) => block.kind === "leave" && Date.parse(block.startsAt) <= now && Date.parse(block.endsAt) > now);
  const next = blocks.filter((block) => Date.parse(block.endsAt) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  return { look: running ? "working" : away ? "leave" : next ? "booked" : "free", block: running ?? away ?? next };
}
const machinesOf = (day: DaySchedule, now: number) => day.machines.map((machine) => {
  const { look, block } = lookAt(day.machineBlocks.filter((each) => each.machineId === machine.id), now);
  return { ...machine, block, look: machine.status === "under_repair" ? ("broken" as const) : look };
});
const operatorsOf = (day: DaySchedule, now: number) => day.operators.map((operator) => ({ ...operator, ...lookAt(day.operatorBlocks.filter((each) => each.operatorId === operator.id), now) }));

/** Under the key numbers, so nobody scrolls to find a free machine or operator. A tap shows which ones. */
export function RightNow({ today }: { today: string }) {
  const { t } = useTranslation();
  const day = useDay(today);
  const [who, setWho] = useState<Who>("machines");
  const [open, setOpen] = useState<Look | null>(null);
  if (!day.data) return null;
  const machines = machinesOf(day.data, day.dataUpdatedAt);
  const operators = operatorsOf(day.data, day.dataUpdatedAt);
  const count = (look: Look) => (who === "machines" ? machines : operators).filter((each) => each.look === look).length;
  return (
    <Section title={t("home.rightNow")} actions={
      <Segments label={t("home.rightNow")} value={who} onSelect={setWho} items={[{ value: "machines", label: t("home.machinesTab") }, { value: "operators", label: t("home.operatorsTab") }]} />
    }>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {LOOKS[who].map((look) => (
          <Button key={look} type="button" variant="outline" aria-haspopup="dialog" onClick={() => setOpen(look)} className="h-12 justify-start border-border px-4">
            <span aria-hidden className={`size-2 rounded-full ${DOT[look]}`} />
            {t(`home.machine.${look}`)}
            <span className="ml-auto text-base font-semibold tabular-nums">{count(look)}</span>
          </Button>
        ))}
      </div>
      <Sheet title={t(who === "machines" ? "home.machinesTab" : "home.operatorsTab")} open={open !== null} onClose={() => setOpen(null)}>
        {open && (
          <Tabs value={open} onValueChange={(next) => setOpen(next as Look)} className="gap-6">
            <TabsList className="grid h-auto! w-full grid-cols-2 bg-secondary sm:grid-cols-4">
              {LOOKS[who].map((look) => <TabsTrigger key={look} value={look} className="h-9 text-xs">{t(`home.machine.${look}`)} {count(look)}</TabsTrigger>)}
            </TabsList>
            <TabsContent value={open} className="grid gap-6">
              {who === "machines" ? <Machines rows={machines.filter((each) => each.look === open)} look={open} /> : <Operators rows={operators.filter((each) => each.look === open)} />}
            </TabsContent>
          </Tabs>
        )}
      </Sheet>
    </Section>
  );
}

function Doing({ block }: { block: BoardBlock }) {
  const { t, i18n } = useTranslation();
  const name = useName();
  const time = (at: string) => timeText(new Date(at), i18n.language);
  return (
    <span className="text-sm">
      {block.farmerName ? `${block.farmerName}, ${name(block.villageName, block.villageNameHi)}` : t(`board.look.${block.kind}`)}
      {block.kind !== "leave" && <span className="block text-muted">{time(block.startsAt)} – {time(block.endsAt)}</span>}
    </span>
  );
}

function Machines({ rows, look }: { rows: ReturnType<typeof machinesOf>; look: Look }) {
  const { t } = useTranslation();
  // What is wrong is kept with the repairs, not on the day board.
  const repairs = useQuery({ queryKey: ["machines"], queryFn: () => call<MachineBoard>("/api/machines"), enabled: look === "broken" });
  const problemOf = (id: number) => repairs.data?.machines.find((machine) => machine.id === id)?.problem?.note;
  if (rows.length === 0) return <Empty>{t("home.noMachines")}</Empty>;
  return (
    <>
      {[...new Set(rows.map((machine) => machine.type))].map((type) => {
        const list = rows.filter((machine) => machine.type === type);
        return (
          <section key={type}>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3>{t(`board.type.${type}`, type)} <span className="font-normal text-muted">{list.length}</span></h3>
              {look === "free" && WORK[type] && list.some((machine) => machine.hoursLeft === null || machine.hoursLeft > 0) && (
                <Button asChild variant="outline" size="sm" className="border-input pointer-coarse:h-11"><Link href={`/office/new-booking?work=${WORK[type]}`} aria-label={`${t("home.book")}: ${t(`board.type.${type}`, type)}`}><CalendarPlus aria-hidden /> {t("home.book")}</Link></Button>
              )}
            </div>
            <ul className={look === "free" ? "flex flex-wrap gap-x-2" : "divide-y divide-line border-y border-line"}>
              {list.map(({ id, code, block, hoursLeft }) => (
                <li key={id} className="flex items-center gap-3 py-1.5">
                  <Badge variant="outline" className="gap-1.5 rounded-md px-2.5 py-1 text-sm"><span aria-hidden className={`size-2 rounded-full ${DOT[look]}`} />{code}</Badge>
                  {/* No new job can be put on it until the service is done. */}
                  {look === "free" && hoursLeft !== null && hoursLeft <= 0 && <span className="text-sm font-medium text-danger">{t("home.serviceFirst")}</span>}
                  {look === "broken" ? <span className="text-sm">{problemOf(id)}</span> : look !== "free" && block && <Doing block={block} />}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {look === "broken" && <Button asChild variant="outline" className="justify-self-start border-input pointer-coarse:h-11"><Link href="/office/machines#broken">{t("home.fix")}</Link></Button>}
    </>
  );
}

function Operators({ rows }: { rows: ReturnType<typeof operatorsOf> }) {
  const { t } = useTranslation();
  if (rows.length === 0) return <Empty>{t("home.nobody")}</Empty>;
  return (
    <ul className="divide-y divide-line border-y border-line">
      {rows.map(({ id, name, phone, block, look }) => (
        <li key={id} className="flex items-center justify-between gap-3 py-2">
          <span className="grid min-w-0"><span className="font-medium">{name}</span>{look !== "free" && block && <Doing block={block} />}</span>
          <Button asChild variant="outline" size="sm" className="border-input pointer-coarse:h-11"><a href={`tel:+91${phone}`} aria-label={`${t("requests.callNow")}: ${name}`}><Phone aria-hidden /> {t("requests.callNow")}</a></Button>
        </li>
      ))}
    </ul>
  );
}
