"use client";
import { useState } from "react";
import { Tractor, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import { fromIndia, timeText } from "@/shared/dates";
import type { BoardBlock, DaySchedule } from "@/shared/schemas/board";
import { useName } from "./parts";

// Work is from 6 am to 8 pm. The board starts an hour earlier, so the drive to a 6 am job shows.
const FROM = 5;
const TO = 20;
const MARKS = Array.from({ length: TO - FROM }, (_, i) => FROM + i);
type Look = "scheduled" | "in_progress" | "completed" | "service" | "breakdown" | "leave";
const LOOK: Record<Look, string> = {
  scheduled: "border-[#86c8af] bg-[#d7f2e6] text-[#114733]",
  in_progress: "border-gold bg-gold-50 text-gold-700",
  completed: "border-[#a4b9db] bg-[#e8effc] text-[#284576]",
  service: "border-[#b8a8dc] bg-[#ede6fb] text-[#4a3370]",
  breakdown: "border-[#e39388] bg-[#ffe5df] text-[#872f24]",
  leave: "border-dashed border-muted bg-surface text-muted",
};
const DRIVE = "repeating-linear-gradient(45deg, transparent 0 4px, rgb(0 0 0 / 0.22) 4px 6px)";
const lookOf = (block: BoardBlock): Look =>
  block.kind !== "job"
    ? block.kind
    : block.status === "in_progress" || block.status === "completed"
      ? block.status
      : "scheduled";

type Line = {
  key: string;
  name: string;
  note: string | null;
  bad: boolean;
  blocks: (BoardBlock & { workStart: number })[];
};

export function DayBoard({
  data,
  now,
  onOpen,
}: {
  data: DaySchedule;
  now: number;
  onOpen: (bookingId: number) => void;
}) {
  const { t } = useTranslation();
  const [busyOnly, setBusyOnly] = useState(false);
  const opens = Date.parse(fromIndia(data.day, FROM).toISOString());
  const shuts = Date.parse(fromIndia(data.day, TO).toISOString());
  const place = (at: number) => ((Math.min(Math.max(at, opens), shuts) - opens) / (shuts - opens)) * 100;
  // An operator's block has no drive of its own: work starts when the job's machine starts.
  const workStart = new Map(
    data.machineBlocks
      .filter((b) => b.bookingId)
      .map((b) => [b.bookingId, Date.parse(b.startsAt) + b.travelMinutes * 60_000]),
  );
  const shown = <B extends BoardBlock>(blocks: B[]) =>
    blocks
      .map((block) => ({
        ...block,
        workStart: Math.max((block.bookingId && workStart.get(block.bookingId)) || 0, Date.parse(block.startsAt)),
      }))
      .filter((block) => Date.parse(block.startsAt) < shuts && Date.parse(block.endsAt) > opens);
  // A job that runs late still has its machine, so it is drawn up to now.
  const drawnEnd = (block: BoardBlock) =>
    Math.max(Date.parse(block.endsAt), block.status === "in_progress" && now > opens && now < shuts ? now : 0);
  const types = [...new Set(data.machines.map((m) => m.type))];
  const groups: { title: string; lines: Line[] }[] = [
    ...types.map((type) => ({
      title: t(`board.type.${type}`),
      lines: data.machines
        .filter((m) => m.type === type)
        .map((m) => ({
          key: `m${m.id}`,
          name: m.code,
          bad: m.status === "under_repair" || (m.hoursLeft !== null && m.hoursLeft <= 0),
          note:
            m.status === "under_repair"
              ? t("board.underRepair")
              : m.hoursLeft !== null && m.hoursLeft <= 0
                ? t("board.serviceDue")
                : m.hoursLeft !== null && m.hoursLeft < 10
                  ? t("board.serviceSoon", { n: Math.round(m.hoursLeft * 10) / 10 })
                  : null,
          blocks: shown(data.machineBlocks.filter((b) => b.machineId === m.id)),
        })),
    })),
    {
      title: t("board.operators"),
      lines: data.operators.map((o) => ({
        key: `o${o.id}`,
        name: o.name,
        note: null,
        bad: false,
        blocks: shown(data.operatorBlocks.filter((b) => b.operatorId === o.id)),
      })),
    },
  ];
  const visible = groups.map((group) => ({
    ...group,
    lines: group.lines.filter((line) => !busyOnly || line.blocks.some((b) => b.bookingId !== null)),
  }));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="hidden flex-wrap gap-x-4 gap-y-2 text-sm md:flex" aria-label={t("board.legend")}>
          {(Object.keys(LOOK) as Look[]).map((look) => (
            <li key={look} className="flex items-center gap-1.5">
              <span className={`size-4 rounded border ${LOOK[look]}`} />
              {t(`board.look.${look}`)}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className="size-4 rounded border border-line" style={{ backgroundImage: DRIVE }} />
            {t("board.look.drive")}
          </li>
        </ul>
        <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-5"
            checked={busyOnly}
            onChange={(e) => setBusyOnly(e.target.checked)}
          />
          {t("design.active")}
        </label>
      </div>
      {busyOnly && visible.every((group) => !group.lines.length) && (
        <p role="status" className={ui.card + " p-5 text-muted"}>
          {t("design.noJobs")}
        </p>
      )}
      <div className={`${ui.card} schedule hidden overflow-x-auto p-3 md:block`}>
        <div className="min-w-[52rem]">
          <div className="ml-36 flex text-xs text-muted" aria-hidden>
            {MARKS.map((hour) => (
              <span key={hour} className="flex-1 border-l border-line pl-1">
                {hour % 12 || 12} {hour < 12 ? "am" : "pm"}
              </span>
            ))}
          </div>
          {visible.map(
            (group, index) =>
              group.lines.length > 0 && (
                <section key={group.title}>
                  <h2 className="mt-3 flex items-center gap-2 rounded-lg bg-canvas p-3 text-sm font-bold">
                    {index < types.length ? <Tractor size={19} /> : <Users size={19} />} {group.title} ·{" "}
                    {group.lines.length}
                  </h2>
                  {group.lines.map((line) => (
                    <div key={line.key} className="flex items-stretch border-t border-line">
                      <div className="flex sticky left-0 z-10 w-36 shrink-0 bg-white flex-col justify-center pr-2">
                        <span className="truncate text-sm font-medium">{line.name}</span>
                        {line.note && (
                          <span className={`text-xs ${line.bad ? "font-semibold text-danger" : "text-gold-700"}`}>
                            {line.note}
                          </span>
                        )}
                      </div>
                      <div
                        className="relative h-16 flex-1"
                        style={{
                          backgroundImage: "linear-gradient(to right, var(--color-line) 1px, transparent 1px)",
                          backgroundSize: `${100 / MARKS.length}% 100%`,
                        }}
                      >
                        {line.blocks.map((block) => {
                          const [left, right, work] = [
                            place(Date.parse(block.startsAt)),
                            place(drawnEnd(block)),
                            place(block.workStart),
                          ];
                          return (
                            <Block
                              key={block.id}
                              block={block}
                              onOpen={onOpen}
                              className={`absolute inset-y-1 overflow-hidden rounded-lg border border-l-4 text-left text-xs ${LOOK[lookOf(block)]}`}
                              style={{ left: `${left}%`, width: `${right - left}%` }}
                            >
                              {work > left && (
                                <span
                                  aria-hidden
                                  className="absolute inset-y-0 left-0"
                                  style={{
                                    width: `${((work - left) / (right - left)) * 100}%`,
                                    backgroundImage: DRIVE,
                                  }}
                                />
                              )}
                              <span
                                className="absolute inset-y-0 right-1 flex flex-col justify-center overflow-hidden"
                                style={{ left: `calc(${((work - left) / (right - left)) * 100}% + 6px)` }}
                              >
                                <BlockText block={block} />
                              </span>
                            </Block>
                          );
                        })}
                        {now > opens && now < shuts && (
                          <span
                            aria-hidden
                            className="pointer-events-none absolute inset-y-0 w-0.5 bg-danger"
                            style={{ left: `${place(now)}%` }}
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </section>
              ),
          )}
        </div>
      </div>
      <div className="grid gap-4 md:hidden">
        {visible.map(
          (group, index) =>
            group.lines.length > 0 && (
              <section key={group.title} className={`${ui.card} p-4`}>
                <h2 className="flex items-center gap-2 rounded-xl bg-brand-50 p-3 font-bold">
                  {index < types.length ? <Tractor size={19} /> : <Users size={19} />} {group.title} ·{" "}
                  {group.lines.length}
                </h2>
                <ul className="divide-y divide-line">
                  {group.lines.map((line) => (
                    <li key={line.key} className="py-3">
                      <p className="flex flex-wrap justify-between gap-2 text-sm">
                        <strong>{line.name}</strong>
                        {line.note ? (
                          <span className={line.bad ? "font-semibold text-danger" : "text-gold-700"}>{line.note}</span>
                        ) : (
                          line.blocks.length === 0 && (
                            <span className="font-medium text-brand-700">{t("board.freeAllDay")}</span>
                          )
                        )}
                      </p>
                      {line.blocks.map((block) => (
                        <Block
                          key={block.id}
                          block={block}
                          onOpen={onOpen}
                          className={`mt-2 flex min-h-14 w-full flex-col justify-center rounded-lg border border-l-4 px-3 py-3 text-left text-sm ${LOOK[lookOf(block)]}`}
                        >
                          <span className="font-semibold">
                            {t("board.look."+lookOf(block))} · <Times block={block} opens={opens} shuts={shuts} />
                          </span>
                          <BlockText block={block} />
                        </Block>
                      ))}
                    </li>
                  ))}
                </ul>
              </section>
            ),
        )}
      </div>
    </>
  );
}

function Block({
  block,
  onOpen,
  ...look
}: {
  block: BoardBlock;
  onOpen: (id: number) => void;
  className: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const id = block.bookingId;
  if (id === null) return <div {...look} title={block.note ?? undefined} />;
  return (
    <button
      type="button"
      {...look}
      title={`${block.farmerName} · ${t("board.look." + lookOf(block))}`}
      aria-label={`${t("board.open")}: ${block.farmerName} · ${t("board.look." + lookOf(block))}`}
      onClick={() => onOpen(id)}
    />
  );
}

function Times({ block, opens, shuts }: { block: BoardBlock & { workStart: number }; opens: number; shuts: number }) {
  const { t, i18n } = useTranslation();
  const text = (at: number) => timeText(new Date(at), i18n.language);
  const leaves = Date.parse(block.startsAt);
  const ends = Date.parse(block.endsAt);
  // Leave and repairs can last for days.
  if (leaves <= opens && ends >= shuts) return <>{t("board.allDay")}</>;
  if (leaves <= opens) return <>{t("board.until", { time: text(ends) })}</>;
  if (ends > shuts) return <>{t("board.from", { time: text(leaves) })}</>;
  return (
    <>
      {text(block.workStart)} – {text(ends)}
      {block.workStart > leaves && <span className="font-normal"> · {t("board.leaves", { time: text(leaves) })}</span>}
    </>
  );
}

function BlockText({ block }: { block: BoardBlock }) {
  const { t } = useTranslation();
  const name = useName();
  if (block.kind !== "job")
    return (
      <span className="truncate">
        {t(`board.look.${block.kind}`)}
        {block.note && `: ${block.note}`}
      </span>
    );
  return (
    <>
      <span className="truncate font-semibold">{block.farmerName}</span>
      <span className="truncate">
        {name(block.villageName, block.villageNameHi)}, {name(block.serviceName, block.serviceNameHi)}
      </span>
    </>
  );
}
