"use client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Segments, Sheet } from "@/components/kit";
import { timeText } from "@/shared/dates";
import type { DaySchedule } from "@/shared/schemas/board";
import { useName } from "./board/parts";
import { useDay } from "./day";

const COLOUR = { free: "bg-brand-100 text-brand-800", working: "bg-gold text-[#3b2503]", booked: "bg-brand-600 text-white", broken: "bg-clay text-white" };
type Look = keyof typeof COLOUR;
const LOOKS = Object.keys(COLOUR) as Look[];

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
    <section aria-label={t("home.machinesNow")} className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <h2>{t("home.machinesNow")}</h2>
      <div className="flex flex-wrap gap-2">
        {LOOKS.map((look) => (
          <button key={look} type="button" aria-haspopup="dialog" onClick={() => setOpen(look)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface py-1 pr-3 pl-1.5 text-sm font-medium hover:bg-canvas pointer-coarse:min-h-11">
            <span className={`grid h-7 min-w-7 place-items-center rounded-md px-1.5 font-bold ${COLOUR[look]}`}>{count(look)}</span>
            {t(`home.machine.${look}`)}
          </button>
        ))}
      </div>
      <Sheet title={t("home.machinesNow")} open={open !== null} onClose={() => setOpen(null)}>
        {open && (
          <div className="grid gap-6">
            <Segments label={t("home.state")} value={open} onSelect={setOpen} items={LOOKS.map((look) => ({ value: look, label: `${t(`home.machine.${look}`)} ${count(look)}` }))} />
            {shown.length === 0 && <Empty>{t("home.noMachines")}</Empty>}
            {types.map((type) => {
              const list = shown.filter((machine) => machine.type === type);
              return (
                <section key={type}>
                  <h3 className="mb-2">{t(`board.type.${type}`, type)} <span className="font-normal text-muted">{list.length}</span></h3>
                  <ul className={open === "free" || open === "broken" ? "flex flex-wrap gap-2" : "divide-y divide-line border-y border-line"}>
                    {list.map(({ id, code, block, hoursLeft }) => (
                      <li key={id} className="flex items-center gap-3 py-1.5">
                        <span className={`rounded-md px-2.5 py-1 text-sm font-semibold ${COLOUR[open]}`}>{code}</span>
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
          </div>
        )}
      </Sheet>
    </section>
  );
}
