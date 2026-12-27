"use client";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, AudioLines, CalendarCheck, CalendarPlus, Clock, Ellipsis, Phone, PhoneMissed, PhoneOff, Search, Undo2, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDate } from "@/components/CalendarDate";
import { Empty, Notice, PageHeader, Pager, Sheet, Tabs } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { VoiceRecorder } from "@/components/VoiceRecorder";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import { mobileDigits, PHONE_PATTERN, type FarmerLookupResult, type GroupOption } from "@/shared/schemas/farmers";
import {
  MAX_VOICE_NOTE_BYTES,
  REQUEST_FILTERS,
  REQUEST_STATUSES,
  REQUESTS_PER_PAGE,
  type CallOutcome,
  type RequestFilter,
  type RequestItem,
  type RequestPage,
  type RequestStatus,
  type ServiceOption,
} from "@/shared/schemas/requests";
import { villageLabel } from "../farmers/VillagePicker";
import { boardLink, FarmerNews } from "../new-booking/FarmerBox";
import { waitText } from "../new-booking/NewBooking";

/** New requests come in while this page is open, so the list is read again this often. */
const FRESH = 15_000;
const HOUR = 3_600_000;
/** The height of our other boxes, and easy to hit with a finger. */
const TALL = "h-10! bg-surface pointer-coarse:h-11!";
type Open = { kind: "called" | "decline" | "voice"; item: RequestItem } | { kind: "missed" | "group" };
type Done = { text: string; /** This request has a new sound. */ voice?: number; undo?: { id: number; logId: number } };

/** A new farmer is shown by the name they gave on the phone. */
const nameOf = (item: RequestItem) => item.farmerName ?? item.told?.fullName ?? item.callerPhone;
const bookLink = (item: RequestItem) => (item.channel === "group" ? `/office/groups?book=${item.farmerGroupId ?? ""}&request=${item.id}` : `/office/new-booking?request=${item.id}`);

export function RequestsScreen({ first, initialStatus, initialSearch, services, groups }: {
  first: RequestPage; initialStatus: RequestStatus; initialSearch: string; services: ServiceOption[]; groups: GroupOption[];
}) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const [status, setStatus] = useState(initialStatus);
  const [typed, setTyped] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [channel, setChannel] = useState<RequestFilter | "all">("all");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Open | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  // A replaced voice note has the same address, so a new number makes the player read it again.
  const [audioVersions, setAudioVersions] = useState<Record<number, number>>({});
  const [problem, setProblem] = useState("");
  // The request beside the list. On a phone the list and the request take turns, so there it opens on a tap.
  const [picked, setPicked] = useState<{ id: number | null; index: number }>({ id: first.items[0]?.id ?? null, index: 0 });
  const [reading, setReading] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reading && window.matchMedia("(max-width: 63.99rem)").matches) top.current?.scrollIntoView();
  }, [reading]);
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(typed.trim()); setPage(1); }, typed.trim() === search ? 0 : 300);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only typing starts a new search
  }, [typed]);

  const atStart = status === initialStatus && search === initialSearch && channel === "all" && page === 1;
  const list = useQuery({
    queryKey: ["requests", status, search, channel, page],
    queryFn: () => call<RequestPage>(`/api/requests?${new URLSearchParams({ status, page: String(page), pageSize: String(REQUESTS_PER_PAGE), ...(search && { search }), ...(channel !== "all" && { channel }) })}`),
    refetchInterval: FRESH, staleTime: 0, placeholderData: keepPreviousData, ...(atStart ? { initialData: first } : {}),
  });
  const data = list.data;
  const items = data?.items ?? [];
  // One that has left the list gives its place to the next one.
  if (data && !list.isPlaceholderData && !items.some((item) => item.id === picked.id)) {
    const index = Math.max(0, Math.min(picked.index, items.length - 1));
    const id = items[index]?.id ?? null;
    if (id !== picked.id) setPicked({ id, index });
    if (reading) setReading(false);
  }
  const current = items.find((item) => item.id === picked.id);
  const problemText = (error: ApiError) => (error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
  const reload = () => queries.invalidateQueries({ queryKey: ["requests"] });

  function show(next: RequestStatus) {
    window.history.replaceState(null, "", next === "new" ? "/office/requests" : `/office/requests?show=${next}`);
    setStatus(next);
    setPage(1);
    setProblem("");
    setPicked({ id: null, index: 0 });
    setReading(false);
  }
  function start(next: Open) {
    setProblem("");
    setDone(null);
    setOpen(next);
  }
  function finish(next: Done) {
    setOpen(null);
    setDone(next);
    if (next.undo) {
      // This one is dealt with: go on to the next.
      const index = items.findIndex((item) => item.id === next.undo!.id);
      const after = items[index + 1] ?? items[index - 1];
      if (after) setPicked({ id: after.id, index });
      setReading(false);
    }
    if (next.voice) setAudioVersions({ ...audioVersions, [next.voice]: (audioVersions[next.voice] ?? 0) + 1 });
    void reload();
  }
  async function undo(what: NonNullable<Done["undo"]>) {
    setDone(null);
    try {
      await call(`/api/requests/${what.id}/undo`, { body: { logId: what.logId } });
      setDone({ text: t("requests.undone") });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(problemText(error));
    }
    void reload();
  }

  return (
    <div className="grid gap-6">
      <PageHeader title={t("menu.requests")} note={t("requests.intro")} actions={<>
        <Link href="/office/new-booking" className={ui.primary}><CalendarPlus aria-hidden size={18} /> {t("menu.newBooking")}</Link>
        <button type="button" className={ui.secondary} onClick={() => start({ kind: "missed" })}><PhoneMissed aria-hidden size={17} /> {t("requests.addMissed")}</button>
        <button type="button" className={ui.secondary} onClick={() => start({ kind: "group" })}><Users aria-hidden size={17} /> {t("requests.addGroup")}</button>
      </>} />

      <section data-paged className="grid scroll-mt-20 gap-4" aria-busy={list.isFetching}>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-96"><Tabs label={t("khata.status")} value={status} items={REQUEST_STATUSES.map((each) => ({ value: each, label: t(`requests.statuses.${each}`), ...(data && { count: data.counts[each] }) }))} onSelect={show} /></div>
          <div className="flex gap-2 max-sm:w-full">
            <div className="relative flex-1 sm:w-60">
              <Search aria-hidden size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" name="search" autoComplete="off" aria-label={t("requests.search")} placeholder={t("requests.search")} value={typed} onChange={(event) => setTyped(event.target.value)} className={`pl-9 ${TALL}`} />
            </div>
            <Select value={channel} onValueChange={(next) => { setChannel(next as typeof channel); setPage(1); }}>
              <SelectTrigger aria-label={t("requests.channel")} className={`w-40 ${TALL}`}><SelectValue /></SelectTrigger>
              <SelectContent position="popper" align="end">
                {(["all", ...REQUEST_FILTERS] as const).map((each) => <SelectItem key={each} value={each} className="pointer-coarse:min-h-11">{t(`requests.channels.${each}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        {!open && done && (
          <div className="sticky top-2 z-10"><Notice tone="good" role="status">
            <span className="flex-1">{done.text}</span>
            {done.undo && <Button type="button" variant="outline" size="sm" className="border-input" onClick={() => void undo(done.undo!)}><Undo2 aria-hidden /> {t("requests.undo")}</Button>}
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("design.close")} onClick={() => setDone(null)}><X aria-hidden /></Button>
          </Notice></div>
        )}
        {!open && problem && <Notice tone="bad" role="alert">{problem}</Notice>}
        {list.isError && <Notice tone="bad" role="alert">{list.error instanceof ApiError ? problemText(list.error) : t("api.SERVER_ERROR")}</Notice>}

        {!data ? !list.isError && <p role="status" className="py-4 text-muted">{t("auth.wait")}</p>
          : data.items.length === 0 ? <Empty>{t(search || channel !== "all" ? "requests.noneFound" : "requests.none")}</Empty>
          : (
            <div ref={top} className={`grid scroll-mt-4 items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] ${list.isPlaceholderData ? "opacity-60" : ""}`}>
              <div className={reading ? "max-lg:hidden" : ""}>
                <ul aria-label={t("requests.list")} className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                  {items.map((item, index) => <li key={item.id}><RequestRow item={item} open={item.id === current?.id} onPick={() => { setPicked({ id: item.id, index }); setReading(true); }} /></li>)}
                </ul>
                <Pager page={data.page} size={REQUESTS_PER_PAGE} total={data.total} busy={list.isPlaceholderData} onPage={(next) => { setPage(next); setPicked({ id: null, index: 0 }); }} />
              </div>
              {current && (
                <div className={`lg:sticky lg:top-4 ${reading ? "" : "max-lg:hidden"}`}>
                  <Button type="button" variant="ghost" className="mb-2 h-11 px-2 lg:hidden" onClick={() => setReading(false)}><ArrowLeft aria-hidden /> {t("requests.back")}</Button>
                  <RequestDetails key={current.id} item={current} sound={audioVersions[current.id] ?? 0} onOpen={(kind) => start({ kind, item: current })} />
                </div>
              )}
            </div>
          )}
      </section>

      <Sheet title={t("requests.whatHappened")} note={open?.kind === "called" && nameOf(open.item)} open={open?.kind === "called"} onClose={() => setOpen(null)}>
        {open?.kind === "called" && <AfterCall item={open.item} problemText={problemText} onDone={finish} />}
      </Sheet>
      <Sheet title={t("requests.declineTitle")} note={open?.kind === "decline" && nameOf(open.item)} open={open?.kind === "decline"} onClose={() => setOpen(null)}>
        {open?.kind === "decline" && <Decline item={open.item} problemText={problemText} onDone={finish} />}
      </Sheet>
      <Sheet title={t("requests.voiceTitle")} note={open?.kind === "voice" && nameOf(open.item)} open={open?.kind === "voice"} onClose={() => setOpen(null)}>
        {open?.kind === "voice" && <AddVoice item={open.item} problemText={problemText} onDone={finish} />}
      </Sheet>
      <Sheet title={t("requests.addMissed")} note={t("requests.missedNote")} open={open?.kind === "missed"} onClose={() => setOpen(null)}>
        {open?.kind === "missed" && <AddMissed problemText={problemText} onSaved={() => void reload()} />}
      </Sheet>
      <Sheet title={t("requests.addGroup")} note={t("requests.groupNote")} open={open?.kind === "group"} onClose={() => setOpen(null)}>
        {open?.kind === "group" && <AddGroup services={services} groups={groups} problemText={problemText} onDone={finish} />}
      </Sheet>
    </div>
  );
}

type Words = ReturnType<typeof useTranslation>;
const isOpen = (item: RequestItem) => item.status === "new" || item.status === "called_back";
const workOf = (item: RequestItem, i18n: Words["i18n"]) => (i18n.language === "hi" && item.serviceNameHi) || item.serviceName;
const villageOf = (item: RequestItem, i18n: Words["i18n"]) => item.farmerVillageName && villageLabel({ name: item.farmerVillageName, nameHi: item.farmerVillageNameHi }, i18n.language);

/** One line of the list: who, what for, how long they wait, and what happened on the last call. */
function RequestRow({ item, open, onPick }: { item: RequestItem; open: boolean; onPick: () => void }) {
  const { t, i18n } = useTranslation();
  const { lastCall } = item;
  const due = lastCall?.outcome === "later" && lastCall.due;
  return (
    <button type="button" aria-current={open ? "true" : undefined} onClick={onPick}
      className="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-l-4 border-transparent px-4 py-2.5 text-left hover:bg-canvas aria-[current]:border-primary aria-[current]:bg-accent">
      <span className="truncate font-semibold">{nameOf(item)}</span>
      <span className="text-sm text-muted-foreground">{isOpen(item) ? waitText(t, item.waitedSeconds) : item.handledAt && <When at={item.handledAt} />}</span>
      <span className="truncate text-sm text-muted-foreground">{[workOf(item, i18n) ?? t(`requests.channels.${item.channel}`), villageOf(item, i18n)].filter(Boolean).join(" · ")}</span>
      <span className="flex items-center justify-end gap-2 text-sm">
        {item.hasVoiceNote && <AudioLines aria-label={t("requests.voiceTitle")} className="size-4 text-muted-foreground" />}
        {isOpen(item) && due && <span className="font-semibold text-danger">{t("requests.late")}</span>}
        {isOpen(item) && lastCall?.outcome === "no_answer" && <span className="text-muted-foreground">{t("requests.tried", { count: lastCall.tries })}</span>}
      </span>
    </button>
  );
}

/** Everything known about one request, and the two things staff do next. */
function RequestDetails({ item, sound, onOpen }: { item: RequestItem; sound: number; onOpen: (kind: "called" | "decline" | "voice") => void }) {
  const { t, i18n } = useTranslation();
  const { asked, told, lastCall } = item;
  const toldVillage = told && (i18n.language === "hi" ? told.villageNameHi : told.villageName);
  const work = workOf(item, i18n);
  const lines: [string, ReactNode][] = [
    ["auth.phone", <a key="phone" href={`tel:+91${item.callerPhone}`} className="tabular-nums hover:underline">{item.callerPhone}</a>],
    ["farmers.village", villageOf(item, i18n)],
    ["requests.group", item.groupName],
    ["requests.work", work ? <>{work}{asked?.machines && <> · {t("ask.part", { machine: asked.machine, machines: asked.machines })}</>}</> : <span className="font-normal text-muted-foreground">{t("requests.askWork")}</span>],
    ["requests.toolKind", (asked ?? told)?.toolKind && t(`board.tool.${(asked ?? told)!.toolKind}`)],
    [told?.toolKind ? "desk.tools" : "desk.machines", told?.machines],
    // For a new farmer it is the title already.
    ["requests.toldName", item.farmerName && told?.fullName],
    ["requests.toldVillage", toldVillage ? told.villageId !== item.farmerVillageId && toldVillage : told?.villageSaid && t("requests.unknownVillage", { name: told.villageSaid })],
    ["requests.toldSize", told?.quantity && t(`requests.sizes.${told.quantity.unit}`, { count: told.quantity.amount })],
    ["requests.field", asked && !asked.toolKind && (item.fields.find((field) => field.id === asked.fieldId)?.label ?? t("requests.askField"))],
    ["requests.crop", (asked ?? told)?.crop && t(`requests.crops.${(asked ?? told)!.crop}`)],
    ["requests.preferredDate", (asked?.preferredDate ?? told?.day) && <CalendarDate day={(asked?.preferredDate ?? told?.day)!} />],
    ["requests.toldTime", told?.time && t(`requests.times.${told.time}`)],
    ["requests.checked", told && (told.confirmed ? t("requests.saidYes") : <span className="text-danger">{t("requests.noYes")}</span>)],
    ["requests.asked", <When key="asked" at={item.receivedAt} />],
    ["requests.wait", isOpen(item) && waitText(t, item.waitedSeconds)],
    ["requests.lastCall", isOpen(item) && lastCall && (
      <span className={lastCall.outcome === "later" && lastCall.due ? "text-danger" : ""}>
        {lastCall.outcome === "no_answer" ? <>{t("requests.tried", { count: lastCall.tries })}, <When at={lastCall.at} /></> : <>{t(lastCall.due ? "requests.callDue" : "requests.callAt")} <When at={lastCall.at} /></>}
      </span>
    )],
    [`requests.statuses.${item.status}`, !isOpen(item) && item.handledAt && <When at={item.handledAt} />],
    ["requests.workStarts", item.booking && (item.booking.startsAt ? <When at={item.booking.startsAt} /> : (item.booking.status === "cancelled" || item.booking.status === "queued") && t(`requests.bookingIs.${item.booking.status}`))],
    ["requests.why", item.declined?.reason],
    // Declining writes the reason under the farmer's own words. Here they stand apart.
    ["requests.said", (item.declined ? item.declined.note : item.note) && <span className="whitespace-pre-line">{item.declined ? item.declined.note : item.note}</span>],
  ];
  return (
    <Card className="gap-0 overflow-hidden border-border py-0 shadow-none">
      <CardContent className="px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-sans text-xl font-semibold">{item.farmerName ? <Link href={`/office/farmers/${item.farmerId}`} className="hover:underline">{item.farmerName}</Link> : nameOf(item)}</h2>
            {!item.farmerName && <p className="text-sm text-muted-foreground">{t("requests.newNumber")}</p>}
          </div>
          <Badge variant="secondary">{t(`requests.channels.${asked ? "link" : told ? "phone_line" : item.channel}`)}</Badge>
        </div>
        <dl className="mt-3 divide-y divide-border border-t border-border">
          {lines.filter(([, value]) => value).map(([label, value]) => (
            <div key={label} className="flex justify-between gap-6 py-2">
              <dt className="shrink-0 text-muted-foreground">{t(label)}</dt>
              <dd className="min-w-0 text-right font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {isOpen(item) && item.farmerId && item.channel !== "group" && <div className="mt-2"><FarmerNews phone={item.callerPhone} requestId={item.id} /></div>}
        {item.hasVoiceNote && <audio key={sound} controls preload="none" src={`/api/requests/${item.id}/voice-note?v=${sound}`} className="mt-2 h-10 w-full" />}
      </CardContent>
      {isOpen(item) && (
        <CardFooter className="gap-2 border-t border-border bg-canvas px-5 py-3 pt-3!">
          <Button asChild className="flex-1 pointer-coarse:h-11"><a href={`tel:+91${item.callerPhone}`} onClick={() => onOpen("called")}><Phone aria-hidden /> {t("requests.callNow")}</a></Button>
          <Button asChild variant="outline" className="flex-1 border-input pointer-coarse:h-11"><Link href={bookLink(item)}><CalendarPlus aria-hidden /> {t(item.channel === "group" ? "requests.bookGroup" : "requests.book")}</Link></Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label={t("requests.more", { name: nameOf(item) })}><Ellipsis aria-hidden /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="border-border">
              <DropdownMenuItem className="pointer-coarse:min-h-11" onSelect={() => onOpen("voice")}><AudioLines aria-hidden /> {t(item.hasVoiceNote ? "requests.replaceAudio" : "requests.attachAudio")}</DropdownMenuItem>
              <DropdownMenuItem className="pointer-coarse:min-h-11" variant="destructive" onSelect={() => onOpen("decline")}><X aria-hidden /> {t("requests.decline")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardFooter>
      )}
      {item.booking && (item.booking.startsAt || item.booking.status === "queued") && (
        <CardFooter className="gap-2 border-t border-border bg-canvas px-5 py-3 pt-3!">
          <Button asChild variant="outline" className="flex-1 border-input pointer-coarse:h-11"><Link href={boardLink(item.booking.id, item.booking.startsAt)}><CalendarCheck aria-hidden /> {t(item.booking.startsAt ? "desk.seeOnBoard" : "desk.seeInList")}</Link></Button>
          <Button asChild variant="outline" className="flex-1 border-input pointer-coarse:h-11"><a href={`tel:+91${item.callerPhone}`}><Phone aria-hidden /> {t("requests.callNow")}</a></Button>
        </CardFooter>
      )}
    </Card>
  );
}

type Answer = { problemText: (error: ApiError) => string; onDone: (done: Done) => void };

/** Runs one save at a time and keeps what went wrong. */
function useSave(problemText: Answer["problemText"]) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    setFields({});
    try {
      await work();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(problemText(error));
      setFields(error.fields);
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, fields, setProblem, notice: problem && <Notice tone="bad" role="alert">{problem}</Notice> };
}

function AfterCall({ item, problemText, onDone }: Answer & { item: RequestItem }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { busy, run, notice } = useSave(problemText);
  const [picking, setPicking] = useState(false);
  const [now] = useState(() => Date.now());
  const name = nameOf(item);
  const evening = Date.parse(`${indiaDay(now)}T18:00:00+05:30`);
  const times = [
    { key: "inHour", at: now + HOUR },
    ...(evening - now > HOUR ? [{ key: "evening", at: evening }] : []),
    { key: "tomorrow", at: Date.parse(`${indiaDay(now + 24 * HOUR)}T09:00:00+05:30`) },
  ];
  const log = (body: CallOutcome) => call<{ logId: number }>(`/api/requests/${item.id}/called`, { body });
  const save = (body: CallOutcome, text: string) => run(async () => {
    const { logId } = await log(body);
    onDone({ text, undo: { id: item.id, logId } });
  });
  const choice = (icon: ReactNode, text: string, help: string, onClick: () => void, main = false) => (
    <Button type="button" variant={main ? "default" : "outline"} disabled={busy} onClick={onClick} className={`h-auto w-full justify-start gap-3 px-4 py-3 text-left whitespace-normal ${main ? "" : "border-input"}`}>
      {icon}<span className="grid"><span className="font-semibold">{text}</span><span className="font-normal opacity-80">{help}</span></span>
    </Button>
  );
  return (
    <div className="grid gap-3">
      <p className="mb-1 text-2xl font-semibold tabular-nums"><a href={`tel:+91${item.callerPhone}`}>{item.callerPhone}</a></p>
      {notice}
      {choice(<CalendarCheck aria-hidden />, t("requests.bookNow"), t("requests.bookNowHelp"), () => void run(async () => { await log({ outcome: "talked" }); router.push(bookLink(item)); }), true)}
      {choice(<PhoneOff aria-hidden />, t("requests.noAnswer"), t("requests.noAnswerHelp"), () => void save({ outcome: "no_answer" }, t("requests.noAnswerDone", { name })))}
      {choice(<Clock aria-hidden />, t("requests.callLater"), t("requests.callLaterHelp"), () => setPicking(!picking))}
      {picking && (
        <div role="group" aria-label={t("requests.callLater")} className="flex flex-wrap gap-2 pl-4">
          {times.map((each) => <Button key={each.key} type="button" variant="secondary" disabled={busy} onClick={() => void save({ outcome: "later", at: new Date(each.at).toISOString() }, t("requests.laterDone", { name }))}>{t(`requests.when.${each.key}`)}</Button>)}
        </div>
      )}
      {choice(<X aria-hidden />, t("requests.notNeeded"), t("requests.notNeededHelp"), () => void run(async () => {
        const { logId } = await call<{ logId: number }>(`/api/requests/${item.id}/decline`, { body: { note: t("requests.notNeededReason") } });
        onDone({ text: t("requests.declined", { name }), undo: { id: item.id, logId } });
      }))}
    </div>
  );
}

function Decline({ item, problemText, onDone }: Answer & { item: RequestItem }) {
  const { t } = useTranslation();
  const { busy, run, notice, fields } = useSave(problemText);
  const [reason, setReason] = useState("");
  return (
    <form className="grid gap-4" noValidate onSubmit={(event) => { event.preventDefault(); void run(async () => {
      const { logId } = await call<{ logId: number }>(`/api/requests/${item.id}/decline`, { body: { note: reason } });
      onDone({ text: t("requests.declined", { name: nameOf(item) }), undo: { id: item.id, logId } });
    }); }}>
      {notice}
      <Field id="reason" label={t("requests.declineReason")} problem={fields.note}><Input id="reason" name="reason" autoComplete="off" className={TALL} value={reason} onChange={(event) => setReason(event.target.value)} aria-invalid={Boolean(fields.note)} /></Field>
      <Button type="submit" variant="destructive" size="lg" className="justify-self-start" disabled={busy || reason.trim().length < 3}>{t("requests.confirmDecline")}</Button>
    </form>
  );
}

function AddVoice({ item, problemText, onDone }: Answer & { item: RequestItem }) {
  const { t } = useTranslation();
  const { busy, run, notice, setProblem } = useSave(problemText);
  function save(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_VOICE_NOTE_BYTES) return setProblem(t("requests.audioTooLarge"));
    void run(async () => {
      const body = new FormData();
      body.append("audio", file);
      const response = await fetch(`/api/requests/${item.id}/voice-note`, { method: "POST", body }).catch(() => { throw new ApiError(0, "NO_CONNECTION", "No connection."); });
      if (!response.ok) {
        const answer = await response.json().catch(() => null);
        throw new ApiError(response.status, answer?.error?.code ?? "UPLOAD_FAILED", answer?.error?.message ?? "Upload failed.", answer?.error?.fields);
      }
      onDone({ text: t("requests.audioSaved"), voice: item.id });
    });
  }
  return (
    <div className="grid justify-items-start gap-5">
      {notice}
      <VoiceRecorder label={t("record.start")} disabled={busy} onRecorded={save} />
      <Field id="audio" label={t("requests.audioFile")} help={t("requests.voiceNoteHint")}><Input id="audio" type="file" accept="audio/*" disabled={busy} className={`cursor-pointer ${TALL}`} onChange={(event) => save(event.target.files?.[0])} /></Field>
      {busy && <p role="status" className="text-sm text-muted">{t("auth.wait")}</p>}
    </div>
  );
}

/** For copying a list of missed calls: the number and the time, one after the other. */
function AddMissed({ problemText, onSaved }: { problemText: Answer["problemText"]; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const { busy, run, notice, fields } = useSave(problemText);
  const [phone, setPhone] = useState("");
  const [calledAt, setCalledAt] = useState("");
  const [saved, setSaved] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const known = useQuery({
    queryKey: ["lookup", phone], enabled: PHONE_PATTERN.test(phone),
    queryFn: () => call<FarmerLookupResult>(`/api/farmers/lookup?phone=${phone}`),
  }).data?.farmer;
  function submit(event: FormEvent) {
    event.preventDefault();
    setSaved("");
    void run(async () => {
      const { merged } = await call<{ merged: boolean }>("/api/requests", { body: { channel: "missed_call", callerPhone: phone, ...(calledAt && { calledAt: `${calledAt.length === 16 ? `${calledAt}:00` : calledAt}+05:30` }) } });
      setSaved(t(merged ? "requests.merged" : "requests.logged"));
      setPhone("");
      setCalledAt("");
      box.current?.focus();
      onSaved();
    });
  }
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {saved && <Notice tone="good" role="status">{saved}</Notice>}
      {notice}
      <Field id="missedPhone" label={t("auth.phone")} problem={fields.callerPhone} help={known && `${t("requests.knownFarmer")}: ${known.fullName}, ${villageLabel({ name: known.villageName, nameHi: known.villageNameHi }, i18n.language)}`}>
        <Input id="missedPhone" ref={box} name="phone" type="tel" inputMode="numeric" autoComplete="off" placeholder="9876543210" className={TALL} value={phone} onChange={(event) => setPhone(mobileDigits(event.target.value))} aria-invalid={Boolean(fields.callerPhone)} />
      </Field>
      <Field id="calledAt" label={t("requests.calledAt")} problem={fields.calledAt} help={t("requests.calledAtHelp")}>
        <Input id="calledAt" name="calledAt" type="datetime-local" className={TALL} value={calledAt} onChange={(event) => setCalledAt(event.target.value)} aria-invalid={Boolean(fields.calledAt)} />
      </Field>
      <Button type="submit" size="lg" className="justify-self-start" disabled={busy}>{t(busy ? "auth.wait" : "requests.saveMissed")}</Button>
    </form>
  );
}

function AddGroup({ services, groups, problemText, onDone }: Answer & { services: ServiceOption[]; groups: GroupOption[] }) {
  const { t, i18n } = useTranslation();
  const { busy, run, notice, fields, setProblem } = useSave(problemText);
  const [phone, setPhone] = useState("");
  const [groupId, setGroupId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [note, setNote] = useState("");
  const list = (id: string, value: string, onChange: (value: string) => void, items: { id: number; name: string }[]) => (
    <Select value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger id={id} className={`w-full ${TALL}`}><SelectValue placeholder={t("requests.choose")} /></SelectTrigger>
      <SelectContent position="popper">{items.map((each) => <SelectItem key={each.id} value={String(each.id)} className="pointer-coarse:min-h-11">{each.name}</SelectItem>)}</SelectContent>
    </Select>
  );
  return (
    <form className="grid gap-4" noValidate onSubmit={(event) => {
      event.preventDefault();
      if (!groupId) return setProblem(t("requests.chooseGroup"));
      void run(async () => {
        await call("/api/requests", { body: { channel: "group", callerPhone: phone, farmerGroupId: Number(groupId), ...(serviceId && { rentalServiceId: Number(serviceId) }), ...(note.trim() && { note: note.trim() }) } });
        onDone({ text: t("requests.logged") });
      });
    }}>
      {notice}
      <Field id="group" label={t("requests.group")} problem={fields.farmerGroupId}>{list("group", groupId, setGroupId, groups)}</Field>
      <Field id="groupPhone" label={t("requests.groupPhone")} problem={fields.callerPhone}><Input id="groupPhone" name="phone" type="tel" inputMode="numeric" autoComplete="off" placeholder="9876543210" className={TALL} value={phone} onChange={(event) => setPhone(mobileDigits(event.target.value))} aria-invalid={Boolean(fields.callerPhone)} /></Field>
      <Field id="groupWork" label={t("requests.serviceOptional")}>{list("groupWork", serviceId, setServiceId, services.map((each) => ({ id: each.id, name: (i18n.language === "hi" && each.nameHi) || each.name })))}</Field>
      <Field id="groupSaid" label={t("requests.note")} problem={fields.note}><Textarea id="groupSaid" name="note" maxLength={500} className="bg-surface" value={note} onChange={(event) => setNote(event.target.value)} /></Field>
      <Button type="submit" size="lg" className="justify-self-start" disabled={busy}>{t(busy ? "auth.wait" : "requests.saveGroup")}</Button>
    </form>
  );
}

function Field({ id, label, help, problem, children }: { id: string; label: string; help?: ReactNode; problem?: string | undefined; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="grid w-full gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {problem && <p className="text-sm text-danger">{t(problem)}</p>}
      {help && <p className="text-sm text-muted-foreground">{help}</p>}
    </div>
  );
}
