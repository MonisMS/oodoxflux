"use client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Sheet } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { timeText } from "@/shared/dates";
import type { DaySchedule } from "@/shared/schemas/board";
import { useName } from "./board/parts";
import { useDay } from "./day";

const DOT = { free: "bg-emerald-500", working: "bg-gold", booked: "bg-brand-600", broken: "bg-destructive" };
type Look = keyof typeof DOT;
const LOOKS = Object.keys(DOT) as Look[];

function lookAt(day: DaySchedule, now: number) {
  return day.machines.map((machine) => {
    const blocks = day.machineBlocks.filter((block) => block.machineId === machine.id && block.status !== "completed");
    const running = blocks.find((block) => block.status === "in_progress");
    const next = blocks.filter((block) => Date.parse(block.endsAt) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
    const look: Look = machine.status === "under_repair" ? "broken" : running ? "working" : next ? "booked" : "free";
    return { ...machine, look, block: running ?? next };
  });
}

/** One line under the key numbers, so nobody scrolls to find a free machine. A tap shows which ones. */
export function MachinesNow({ today }: { today: string }) {
  const { t, i18n } = useTranslation();
  const name = useName();
  const day = useDay(today);
  const [open, setOpen] = useState<Look | null>(null);
  if (!day.data) return null;
  const machines = lookAt(day.data, day.dataUpdatedAt);
  const count = (look: Look) => machines.filter((machine) => machine.look === look).length;
  const shown = machines.filter((machine) => machine.look === open);
  const types = [...new Set(shown.map((machine) => machine.type))];
  const time = (at: string) => timeText(new Date(at), i18n.language);
  return (
    <section aria-label={t("home.machinesNow")}>
      <h2 className="mb-3">{t("home.machinesNow")}</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {LOOKS.map((look) => (
          <Button key={look} type="button" variant="outline" aria-haspopup="dialog" onClick={() => setOpen(look)} className="h-12 justify-start border-border px-4">
            <span aria-hidden className={`size-2 rounded-full ${DOT[look]}`} />
            {t(`home.machine.${look}`)}
            <span className="ml-auto text-base font-semibold tabular-nums">{count(look)}</span>
          </Button>
        ))}
      </div>
      <Sheet title={t("home.machinesNow")} open={open !== null} onClose={() => setOpen(null)}>
        {open && (
          <Tabs value={open} onValueChange={(next) => setOpen(next as Look)} className="gap-6">
            <TabsList className="grid h-auto! w-full grid-cols-2 bg-secondary sm:grid-cols-4">
              {LOOKS.map((look) => <TabsTrigger key={look} value={look} className="h-9 text-xs">{t(`home.machine.${look}`)} {count(look)}</TabsTrigger>)}
            </TabsList>
            <TabsContent value={open} className="grid gap-6">
            {shown.length === 0 && <Empty>{t("home.noMachines")}</Empty>}
            {types.map((type) => {
              const list = shown.filter((machine) => machine.type === type);
              return (
                <section key={type}>
                  <h3 className="mb-2">{t(`board.type.${type}`, type)} <span className="font-normal text-muted">{list.length}</span></h3>
                  <ul className={open === "free" || open === "broken" ? "flex flex-wrap gap-x-2" : "divide-y divide-line border-y border-line"}>
                    {list.map(({ id, code, block, hoursLeft }) => (
                      <li key={id} className="flex items-center gap-3 py-1.5">
                        <Badge variant="outline" className="gap-1.5 rounded-md px-2.5 py-1 text-sm"><span aria-hidden className={`size-2 rounded-full ${DOT[open]}`} />{code}</Badge>
                        {/* No new job can be put on it until the service is done. */}
                        {open === "free" && hoursLeft !== null && hoursLeft <= 0 && <span className="text-sm font-medium text-danger">{t("home.serviceFirst")}</span>}
                        {block && open !== "free" && open !== "broken" && (
                          <span className="text-sm">
                            {block.farmerName ? `${block.farmerName}, ${name(block.villageName, block.villageNameHi)}` : t(`board.look.${block.kind}`)}
                            <span className="block text-muted">{time(block.startsAt)} – {time(block.endsAt)}</span>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
            </TabsContent>
          </Tabs>
        )}
      </Sheet>
    </section>
  );
}
