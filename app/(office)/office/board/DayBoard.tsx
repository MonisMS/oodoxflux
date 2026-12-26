"use client";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Notice, Segments } from "@/components/kit";
import { useUrlTab } from "@/lib/useUrlTab";
import { fromIndia, timeText } from "@/shared/dates";
import type { BoardBlock, DaySchedule } from "@/shared/schemas/board";
import { useName } from "./parts";

// Work is from 6 am to 8 pm. The board starts an hour earlier, so the drive to a 6 am job shows.
const FROM = 5;
const TO = 20;
const MARKS = Array.from({ length: TO - FROM }, (_, i) => FROM + i);
type Look = "scheduled" | "in_progress" | "completed" | "service" | "breakdown" | "leave";
const LOOK: Record<Look, string> = {
  scheduled: "border-[#7cc095] bg-[#c5e8d0] text-brand-800",
  in_progress: "border-[#e0a030] bg-[#ffdf94] text-[#5c3803]",
  completed: "border-[#9dbbe0] bg-[#d6e5f7] text-[#1d4c84]",
  service: "border-[#bda6dc] bg-[#e6daf5] text-[#533484]",
  breakdown: "border-[#e39783] bg-[#fbd3c8] text-danger",
  leave: "border-dashed border-line-strong bg-surface text-muted",
};
const DRIVE = "repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in srgb, currentColor 28%, transparent) 4px 5px)";
/** The column of machine names. The now line is placed after it. */
const NAMES = "9.5rem";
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
  blocks: (BoardBlock & { workStart: number; /** On an operator's line: what they drive. */ machines?: string })[];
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
  const { t, i18n } = useTranslation();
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
  // A job stands under its operator, its tractor and its implement. Operators come first, because there each job shows once.
  const [group, setGroup] = useUrlTab("by", [...types, "operators", "all"], "operators");
  const machinesOf = (block: BoardBlock) => data.machineBlocks.filter((b) => block.bookingId !== null && b.bookingId === block.bookingId)
    .flatMap((b) => data.machines.filter((m) => m.id === b.machineId))
    .sort((a, b) => Number(b.type === "Tractor") - Number(a.type === "Tractor")).map((m) => m.code).join(" + ");
  const groups: { key: string; title: string; lines: Line[] }[] = [
    ...types.map((type) => ({
      key: type,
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
      key: "operators",
      title: t("board.operators"),
      lines: data.operators.map((o) => ({
        key: `o${o.id}`,
        name: o.name,
        note: null,
        bad: false,
        blocks: shown(data.operatorBlocks.filter((b) => b.operatorId === o.id)).map((block) => ({ ...block, machines: machinesOf(block) })),
      })),
    },
  ];
  const groupsShown = groups.filter((each) => each.lines.length > 0 && (group === "all" || each.key === group));
  const broken = data.machines.filter((m) => m.status === "under_repair");
  const due = data.machines.filter((m) => m.status !== "under_repair" && m.hoursLeft !== null && m.hoursLeft <= 0);
  // Machines and people with nothing on this day share one line.
  const isFree = (line: Line) => line.blocks.length === 0 && !line.note;
  const isNow = now > opens && now < shuts;
  return (
    <>
      <div>
        <Segments label={t("board.show")} value={group} onSelect={setGroup}
          items={[...groups.filter((each) => each.key === "operators"), ...groups.filter((each) => each.key !== "operators")].map((each) => ({ value: each.key, label: each.title })).concat({ value: "all", label: t("board.queue.all") })} />
      </div>
      {(broken.length > 0 || due.length > 0) && (
        <Notice tone="warn">
          {broken.length > 0 && <span><strong className="font-semibold">{t("board.underRepair")}:</strong> {broken.map((m) => m.code).join(", ")} <Link href="/office/machines#broken" className="font-semibold underline underline-offset-2 pointer-coarse:inline-block pointer-coarse:px-1 pointer-coarse:-my-2 pointer-coarse:py-2.5">{t("desk.see")}</Link></span>}
          {due.length > 0 && <span><strong className="font-semibold">{t("board.serviceDue")}:</strong> {due.map((m) => m.code).join(", ")} <Link href="/office/machines#service" className="font-semibold underline underline-offset-2 pointer-coarse:inline-block pointer-coarse:px-1 pointer-coarse:-my-2 pointer-coarse:py-2.5">{t("desk.see")}</Link></span>}
        </Notice>
      )}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-muted max-md:hidden" aria-label={t("board.legend")}>
        {(Object.keys(LOOK) as Look[]).map((look) => (
          <li key={look} className="flex items-center gap-1.5">
            <span className={`size-3 rounded-[3px] border ${LOOK[look]}`} />
            {t(`board.look.${look}`)}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-[3px] border border-line-strong" style={{ backgroundImage: DRIVE }} />
          {t("board.look.drive")}
        </li>
      </ul>
      <div className="overflow-x-auto rounded-lg border border-line max-md:hidden">
        <div className="relative min-w-[56rem]">
          <div className="flex h-9 items-center text-[0.78rem] whitespace-nowrap text-muted" style={{ paddingLeft: NAMES }} aria-hidden>
            {MARKS.map((hour) => (
              <span key={hour} className="flex-1 pl-1.5">
                {hour % 12 || 12} {hour < 12 ? "am" : "pm"}
              </span>
            ))}
          </div>
          {groupsShown.map((group) => (
            <section key={group.title}>
              <h2 className="border-t border-line bg-surface font-sans text-[0.8125rem] font-medium text-muted">
                <span className="sticky left-0 inline-block px-4 pt-3 pb-1.5">
                  <span className="font-semibold text-ink">{group.title}</span> {group.lines.length}
                </span>
              </h2>
              {group.lines.filter((line) => !isFree(line)).map((line) => (
                <div key={line.key} className="flex h-12 items-stretch border-t border-line hover:bg-[#fcfbf9] [html:lang(hi)_&]:h-14">
                  <div className="sticky left-0 z-10 flex shrink-0 flex-col justify-center bg-surface pr-2 pl-4" style={{ width: NAMES }}>
                    <span className="truncate text-sm leading-5!" title={line.name}>{line.name}</span>
                    {line.note && (
                      <span className={`text-[0.75rem] leading-[0.9rem] ${line.bad ? "text-danger" : "text-gold-700"}`} title={line.note}>{line.note}</span>
                    )}
                  </div>
                  <div
                    className="relative flex-1"
                    style={{
                      backgroundImage: "linear-gradient(to right, #efeee8 1px, transparent 1px)",
                      backgroundSize: `${100 / MARKS.length}% 100%`,
                    }}
                  >
                    {line.blocks.map((block) => {
                      const [left, right, work] = [place(Date.parse(block.startsAt)), place(drawnEnd(block)), place(block.workStart)];
                      const drive = ((work - left) / (right - left)) * 100;
                      return (
                        <Block
                          key={block.id}
                          block={block}
                          onOpen={onOpen}
                          className={`absolute inset-y-[3px] overflow-hidden rounded-md border text-left text-[0.78rem] leading-[1.15rem]! [html:lang(hi)_&]:leading-[1.35rem]! ${LOOK[lookOf(block)]}`}
                          style={{ left: `${left}%`, width: `${right - left}%` }}
                        >
                          {work > left && <span aria-hidden className="absolute inset-y-0 left-0" style={{ width: `${drive}%`, backgroundImage: DRIVE }} />}
                          <span className="absolute inset-y-0 right-1 flex flex-col justify-center overflow-hidden" style={{ left: `calc(${drive}% + 8px)` }}>
                            <BlockText block={block} />
                          </span>
                        </Block>
                      );
                    })}
                  </div>
                </div>
              ))}
              {group.lines.some(isFree) && (
                <p className="relative z-10 border-t border-line bg-canvas px-4 py-3 text-sm text-muted">
                  <span className="font-medium text-brand-700">{t("board.freeAllDay")}:</span> {group.lines.filter(isFree).map((line) => line.name).join(", ")}
                </p>
              )}
            </section>
          ))}
          {isNow && (
            <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0" style={{ left: NAMES }}>
              <span className="absolute top-9 bottom-0 w-[2px] -translate-x-1/2 bg-[#cf3f2e]" style={{ left: `${place(now)}%` }} />
              <span className="absolute top-2 -translate-x-1/2 rounded bg-[#c03725] px-1.5 text-xs leading-5 font-semibold whitespace-nowrap text-white shadow-[0_0_0_0.5rem_#fcf9f4]" style={{ left: `clamp(1.75rem, ${place(now)}%, calc(100% - 1.75rem))` }}>
                {timeText(new Date(now), i18n.language)}
              </span>
            </div>
          )}
        </div>
      </div>
      <div className="grid gap-7 md:hidden">
        {groupsShown.map((group) => {
          const free = group.lines.filter(isFree);
          return (
            <section key={group.title}>
              <h2>
                {group.title} <span className="text-sm font-normal text-muted">{group.lines.length}</span>
              </h2>
              <ul className="mt-2 divide-y divide-line border-y border-line">
                {group.lines.filter((line) => !isFree(line)).map((line) => (
                  <li key={line.key} className="grid gap-2 py-3">
                    <span className="font-medium">{line.name}</span>
                    <div className="grid gap-2">
                      {line.note && <p className={`text-sm ${line.bad ? "text-danger" : "text-gold-700"}`}>{line.note}</p>}
                      {line.blocks.map((block) => (
                        <Block key={block.id} block={block} onOpen={onOpen} className={`flex min-h-12 w-full flex-col justify-center rounded-lg border px-3 py-2 text-left text-sm ${LOOK[lookOf(block)]}`}>
                          <PhoneJob block={block} opens={opens} shuts={shuts} />
                        </Block>
                      ))}
                    </div>
                  </li>
                ))}
                {free.length > 0 && (
                  <li className="py-3 text-sm text-muted">
                    <span className="font-medium text-brand-700">{t("board.freeAllDay")}:</span> {free.map((line) => line.name).join(", ")}
                  </li>
                )}
              </ul>
            </section>
          );
        })}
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

/** Who and when on the first line, where and with what below, so a day of jobs is quick to run down. */
function PhoneJob({ block, opens, shuts }: { block: Line["blocks"][number]; opens: number; shuts: number }) {
  const { t, i18n } = useTranslation();
  const name = useName();
  const leaves = Date.parse(block.startsAt);
  const look = lookOf(block);
  const row = "flex flex-wrap items-baseline justify-between gap-x-3";
  if (block.kind !== "job") return <span className={row}><BlockText block={block} /><Times block={block} opens={opens} shuts={shuts} /></span>;
  return (
    <>
      <span className={`${row} font-semibold`}><span>{block.farmerName}</span><Times block={block} opens={opens} shuts={shuts} /></span>
      <span className={row}>
        <span>{name(block.villageName, block.villageNameHi)}, {block.machines || name(block.serviceName, block.serviceNameHi)}</span>
        {look !== "scheduled" ? <span className="font-medium">{t(`board.look.${look}`)}</span>
          : block.workStart > leaves && leaves > opens && <span>{t("board.leaves", { time: timeText(new Date(leaves), i18n.language) })}</span>}
      </span>
    </>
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
  return <>{text(block.workStart)} – {text(ends)}</>;
}

function BlockText({ block }: { block: Line["blocks"][number] }) {
  const { t } = useTranslation();
  const name = useName();
  if (block.kind !== "job")
    return (
      <span className="truncate max-md:whitespace-normal">
        {t(`board.look.${block.kind}`)}
        {block.note && `: ${block.note}`}
      </span>
    );
  return (
    <>
      <span className="truncate font-semibold">{block.farmerName}</span>
      <span className="truncate">
        {name(block.villageName, block.villageNameHi)}, {block.machines || name(block.serviceName, block.serviceNameHi)}
      </span>
    </>
  );
}
