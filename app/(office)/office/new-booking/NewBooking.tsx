"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { splitWork } from "@/shared/split-work";
import { CalendarCheck, FileAudio, MessageSquare, Minus, Phone, Plus, Smartphone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Notice, PageHeader } from "@/components/kit";
import { SpeakButton } from "@/components/SpeakButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { Form as FormProvider, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { keepDraft, readDraft } from "@/lib/draft";
import { ui } from "@/lib/ui";
import { dateText, indiaDay, timeText } from "@/shared/dates";
import { formatAcres, formatMoney, previewAcres, type AreaUnit } from "@/shared/format";
import { DESK_CHANNELS, type DeskResult, type Listened, type Suggestion, type Times } from "@/shared/schemas/desk";
import { mobileDigits, PHONE_PATTERN, type FarmerLookupResult, type VillageItem } from "@/shared/schemas/farmers";
import type { RequestItem, ServiceOption } from "@/shared/schemas/requests";
import { amountIn, understand, type Spoken } from "@/shared/spoken";
import { villageLabel } from "../farmers/VillagePicker";
import { boardLink, FarmerBox, FarmerNews } from "./FarmerBox";
import { dayOf, TimePicker, useClock } from "./TimePicker";

type Farmer = NonNullable<FarmerLookupResult["farmer"]>;
type Props = {
  /** Where this form is kept while it is half filled. */
  draft: string;
  /** The code of the work to start with. */
  work?: string;
  request: RequestItem | null; phone: string; farmer: Farmer | null; services: ServiceOption[]; villages: VillageItem[]; today: string; listens: boolean;
};

/** What staff type or choose. Ids are text here, because that is what a list gives back. */
type Values = {
  phone: string; fullName: string; villageId: string; serviceId: string; toolKind: string; fieldId: string;
  label: string; enteredArea: string; crop: string; estimatedQuantity: string; note: string;
  /** How many machines, or tools. */
  machines: string;
};
/** A half-filled form. */
type Booked = DeskResult & { slot: Suggestion["job"]; name: string; phone: string; /** Null when no price is set. */ price: string | null; work: string; /** The field and village. */ place: string };
type Draft = { values: Values; farmer: Farmer | null; channel: (typeof DESK_CHANNELS)[number]; unit: AreaUnit; wanted: string; picked: string; part: boolean; heard: string; openedAt: number };
const NEW = "new";
/** Someone else may book while this form is open, so the times are read again this often. */
const FRESH = 10_000;

/** False on the server and for the first paint in the browser, where the kept form cannot be read yet. */
const useInBrowser = () => useSyncExternalStore(() => () => {}, () => true, () => false);
const secondsSince = (time: number) => Math.round((Date.now() - time) / 1000);

export function NewBooking(props: Props) {
  const { t } = useTranslation();
  // A new number clears the whole form for the next call.
  const [round, setRound] = useState(0);
  const [used, setUsed] = useState(false);
  const handled = props.request && (props.request.status === "booked" || props.request.status === "declined");
  const inBrowser = useInBrowser();
  const again = () => { setUsed(true); setRound(round + 1); };
  const clear = () => { keepDraft(props.draft, null); setRound(round + 1); };
  if (handled && !used)
    return (
      <div className="grid gap-6">
        <PageHeader title={t("desk.title")} back={{ href: "/office/requests", label: t("menu.requests") }} />
        <Notice tone="info">{t("api.REQUEST_HANDLED")} <button type="button" className={ui.ghost} onClick={again}>{t("desk.another")}</button></Notice>
      </div>
    );
  return <Form key={`${round}:${inBrowser}`} {...props} {...(used ? { request: null, phone: "", farmer: null } : {})} ready={inBrowser} kept={inBrowser ? readDraft<Draft>(props.draft) : null} onAgain={again} onClear={clear} />;
}

function Form({ draft, ready: inBrowser, kept: keptNow, request, work: startWork, phone: startPhone, farmer: startFarmer, services, villages, today, listens, onAgain, onClear }: Props & { ready: boolean; kept: Draft | null; onAgain: () => void; onClear: () => void }) {
  const { t, i18n } = useTranslation();
  const asked = request?.asked ?? null;
  const [kept] = useState(keptNow);
  // What the farmer said is in the note, so nobody asks twice.
  const [said] = useState(() => {
    // The phone line already asked, and the farmer heard it read back.
    const told = request?.told;
    if (told) return { serviceCode: told.serviceCode as Spoken["serviceCode"], toolKind: told.toolKind, crop: told.crop, villageId: told.villageId, quantity: told.quantity, machines: told.machines, fullName: told.fullName ?? "", day: told.day && told.day >= today ? told.day : "" };
    const found = request?.note ? understand(request.note, villages) : {};
    const day = found.inDays === undefined ? "" : indiaDay(Date.parse(request!.receivedAt) + found.inDays * 86_400_000);
    return { ...found, machines: undefined, fullName: "", day: day >= today ? day : "" };
  });
  const serviceOf = (code: string | undefined) => services.find((service) => service.code === code);
  const bighaOf = (villageId: number | undefined) => villages.find((village) => village.id === villageId)?.acresPerBigha;

  const router = useRouter();
  const [openedAt] = useState(() => kept?.openedAt ?? Date.now());
  const [channel, setChannel] = useState<(typeof DESK_CHANNELS)[number]>(kept?.channel ?? "call");
  const [farmer, setFarmer] = useState(kept ? kept.farmer : startFarmer);
  // Letters typed in the number box look for a name.
  const [finding, setFinding] = useState("");
  const [unit, setUnit] = useState<AreaUnit>(kept ? kept.unit : said.quantity?.unit === "acre" ? "acre" : "bigha");
  const form = useForm<Values>({
    defaultValues: kept ? kept.values : (() => {
      const field = asked ? asked.fieldId : startFarmer?.fields[0]?.id;
      const work = services.find((each) => each.id === request?.rentalServiceId) ?? serviceOf(said.serviceCode) ?? serviceOf(startWork);
      const size = said.quantity?.unit === "bigha" || said.quantity?.unit === "acre" ? String(said.quantity.amount) : "";
      return {
        phone: startPhone, fullName: said.fullName, villageId: String(startFarmer?.villageId ?? said.villageId ?? ""), serviceId: String(work?.id ?? ""),
        machines: String(said.machines ?? 1), toolKind: asked?.toolKind ?? said.toolKind ?? "", fieldId: String(field ?? NEW), label: "",
        // For a new field, the size that was said is the size of the field.
        enteredArea: size, crop: asked?.crop ?? said.crop ?? "", note: "",
        estimatedQuantity: asked?.estimatedQuantity !== undefined ? String(asked.estimatedQuantity)
          : ((work && amountIn(said.quantity, work.billingUnit, bighaOf(startFarmer?.fields.find((each) => each.id === field)?.villageId))) ?? ""),
      };
    })(),
  });
  const values = useWatch({ control: form.control }) as Values;
  const { setValue } = form;

  // The day the farmer asked for. Empty until someone says or taps one: then the first free day is offered.
  const [wanted, setWanted] = useState(kept ? (kept.wanted >= today ? kept.wanted : "") : asked && asked.preferredDate >= today ? asked.preferredDate : said.day);
  // A later day that is only looked at, because the day they asked for is full.
  const [looking, setLooking] = useState("");
  const [month, setMonth] = useState("");
  const [picked, setPicked] = useState(kept && kept.picked > new Date().toISOString() ? kept.picked : "");
  const [part, setPart] = useState(kept ? kept.part : asked?.estimatedQuantity !== undefined);
  const clock = useClock();
  const [heard, setHeard] = useState(kept?.heard ?? "");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState<Booked | null>(null);
  const audio = useRef<HTMLInputElement>(null);
  const when = useRef<HTMLElement>(null);

  const now = JSON.stringify({ values, farmer, channel, unit, wanted, picked, part, heard, openedAt } satisfies Draft);
  const [untouched] = useState(now);
  // Leaving the page, or a refresh, keeps what was filled in. An empty form is not worth keeping.
  useEffect(() => {
    if (inBrowser) keepDraft(draft, done || (!kept && now === untouched) ? null : now);
  }, [inBrowser, draft, done, kept, now, untouched]);

  const known = PHONE_PATTERN.test(values.phone);
  const service = services.find((each) => String(each.id) === values.serviceId);
  const isTool = service?.isTakeHome ?? false;
  const savedField = farmer?.fields.find((each) => String(each.id) === values.fieldId);
  const villageId = Number(values.villageId) || undefined;
  const workVillage = isTool ? (farmer?.villageId ?? villageId) : (savedField?.villageId ?? villageId);
  const acres = savedField?.areaAcres ?? previewAcres(values.enteredArea, unit, bighaOf(villageId));
  // A new field is booked whole, so nobody types its size twice. Staff can still ask for a part of it.
  const wholeField = !isTool && !savedField && service?.billingUnit === "acre" && !part;
  // Nobody on the phone knows the hours, but finished jobs do. Half hours, rounded up unless it is only a minute or two over.
  const usualHours = service?.hoursPerAcre && Number(acres) > 0 ? Math.max(0.5, Math.ceil(Number(acres) * service.hoursPerAcre * 2 - 0.1) / 2) : null;
  const amount = Number((!wholeField && values.estimatedQuantity.trim()) || (service?.billingUnit === "acre" ? acres : usualHours) || 0);
  const goodAmount = amount > 0 && amount <= 500;

  // One of several machines from the farmer's own page is already a request of its own.
  const capacity = isTool && values.toolKind ? (service?.mostTools[values.toolKind] ?? 0) : service?.mostMachines;
  const unavailable = capacity === 0;
  const most = asked?.machines ? 1 : Math.min(50, Math.max(1, capacity ?? 1));
  // A form kept from before has no number yet.
  const machines = Math.min(Math.max(Math.floor(Number(values.machines)) || 1, 1), most);

  const portions = isTool ? Array.from({ length: machines }, () => amount) : splitWork(amount, machines);
  // Free times show from the start, like any booking page. Each detail that is filled in makes them exact.
  const job = {
    ...(service && { serviceId: String(service.id) }), ...(workVillage && { villageId: String(workVillage) }),
    ...(service && goodAmount && { quantity: String(amount) }), ...(values.crop && { crop: values.crop }), ...(machines > 1 && { machines: String(machines) }),
  };
  const ready = !done && !isTool;
  const timesOn = (day: string, shown: string) => ({
    queryKey: ["times", job, day, shown],
    queryFn: () => call<Times>(`/api/bookings/times?${new URLSearchParams({ ...job, day, month: shown })}`),
    enabled: ready, staleTime: 0, refetchInterval: FRESH, placeholderData: keepPreviousData,
  });
  // With no day asked for and nothing free today, open on the first free day.
  const first = useQuery({ ...timesOn(today, today.slice(0, 7)), enabled: ready && !wanted });
  const openDay = !wanted && ready && first.data && !first.data.slots.some((slot) => slot.job) && first.data.next ? dayOf(first.data.next) : today;
  const day = looking || wanted || openDay;
  const best = useQuery(timesOn(day, month || day.slice(0, 7)));
  const times = ready ? best.data : undefined;
  const picks = times?.slots.find((slot) => slot.startsAt === picked)?.job ?? null;
  // A time staff tapped may already be promised on the phone, so it is never swapped for another without a word.
  const lost = Boolean(picked && times && !best.isPlaceholderData && !picks);
  const price = useQuery({
    queryKey: ["price", service?.id, farmer?.id, wanted || day],
    queryFn: () => call<{ rate: string | null; minimum: string }>(`/api/bookings/price?${new URLSearchParams({ serviceId: String(service!.id), day: wanted || day, ...(farmer && { farmerId: String(farmer.id) }) })}`),
    enabled: Boolean(service) && !done, placeholderData: keepPreviousData,
  });
  const rate = service && !price.isPlaceholderData ? price.data?.rate : null;
  // Staff always choose the time themselves. The earliest one is only marked.
  const chosen = best.isError ? null : picks;

  function goTo(next: string, how: "asked" | "looking") {
    if (how === "asked") {
      setWanted(next);
      setLooking("");
    } else setLooking(next);
    setMonth("");
    setPicked("");
    setError("");
  }
  async function changePhone(value: string) {
    const digits = mobileDigits(value);
    setError("");
    setValue("phone", digits);
    const found = PHONE_PATTERN.test(digits) ? (await call<FarmerLookupResult>(`/api/farmers/lookup?phone=${digits}`).catch(() => ({ farmer: null }))).farmer : null;
    // The number was changed again while we looked.
    if (form.getValues("phone") !== digits) return;
    if (found || farmer) {
      setFarmer(found);
      setValue("fieldId", String(found?.fields[0]?.id ?? NEW));
      setValue("villageId", found ? String(found.villageId) : "");
      form.clearErrors();
    }
  }
  function typePhone(value: string) {
    form.clearErrors("phone");
    const isName = /[^\d\s+()-]/.test(value);
    setFinding(isName ? value : "");
    if (!isName) return void changePhone(value);
    if (form.getValues("phone")) void changePhone("");
  }
  function pickFarmer(phone: string) {
    setFinding("");
    setValue("fullName", "");
    form.clearErrors();
    void changePhone(phone);
  }
  function chooseService(next: string) {
    if (services.find((each) => String(each.id) === next)?.billingUnit !== service?.billingUnit) setValue("estimatedQuantity", "");
    setValue("serviceId", next);
    setValue("machines", "1");
    form.clearErrors(["serviceId", "estimatedQuantity"]);
    setError("");
  }
  function fillFrom(found: Listened) {
    const work = serviceOf(found.serviceCode) ?? service;
    if (!request && found.phone) void changePhone(found.phone);
    if (found.fullName) setValue("fullName", found.fullName);
    if (found.villageId && !farmer) setValue("villageId", String(found.villageId));
    if (serviceOf(found.serviceCode)) chooseService(String(serviceOf(found.serviceCode)!.id));
    if (found.toolKind) setValue("toolKind", found.toolKind);
    if (found.crop) setValue("crop", found.crop);
    if (found.fieldId && farmer?.fields.some((each) => each.id === found.fieldId)) setValue("fieldId", String(found.fieldId));
    if (found.inDays !== undefined) goTo(indiaDay(Date.parse(`${today}T12:00:00+05:30`) + found.inDays * 86_400_000), "asked");
    const size = work && amountIn(found.quantity, work.billingUnit, bighaOf(savedField?.villageId ?? found.villageId ?? villageId));
    if (size) setValue("estimatedQuantity", size);
    // For a new field, the size that was said is the size of the field.
    if (!savedField && (found.quantity?.unit === "bigha" || found.quantity?.unit === "acre")) {
      setValue("enteredArea", String(found.quantity.amount));
      setUnit(found.quantity.unit);
    }
    setHeard(found.heard);
    form.clearErrors();
  }
  const problemText = (problem: ApiError) => (problem.status === 0 ? t("errors.noConnection") : t(`api.${problem.code}`, problem.message));
  async function readNote(path: string, body?: Blob) {
    setBusy("note");
    setError("");
    try {
      fillFrom(await call<Listened>(path, { method: "POST", body, timeout: 60_000 }));
    } catch (problem) {
      if (!(problem instanceof ApiError)) throw problem;
      setError(problemText(problem));
    } finally {
      setBusy("");
      if (audio.current) audio.current.value = "";
    }
  }

  /** The call was cut short: what is filled in so far waits with the requests, in words, and fills the form next time. */
  async function saveForLater() {
    setError("");
    form.clearErrors();
    if (!known) return form.setError("phone", { message: t("desk.need.phone") });
    const crop = !isTool && values.crop && t(`requests.crops.${values.crop}`);
    const village = !farmer && villages.find((each) => each.id === villageId);
    const facts = [!farmer && values.fullName.trim(), village && villageLabel(village, i18n.language), crop, savedField ? values.fieldId !== String(farmer!.fields[0]?.id) && savedField.label : values.label.trim(),
      isTool ? values.toolKind && t(`requests.tools.${values.toolKind}`) : !savedField && values.enteredArea.trim() && `${values.enteredArea.trim()} ${t(`farmers.units.${unit}`)}`,
      machines > 1 && t(isTool ? "desk.toolCount" : "desk.machineCount", { count: machines }),
      values.estimatedQuantity.trim() && service && `${values.estimatedQuantity.trim()} ${t(`khata.unit.${service.billingUnit}`)}`].filter(Boolean).join(", ");
    setBusy("later");
    try {
      await call("/api/requests", { body: { channel, callerPhone: values.phone, ...(service && { rentalServiceId: service.id }), ...((heard || values.note.trim() || facts) && { note: [heard, values.note.trim(), facts].filter(Boolean).join("\n").slice(0, 500) }) } });
      keepDraft(draft, null);
      router.push(`/office/requests?find=${values.phone}`);
    } catch (problem) {
      setBusy("");
      if (!(problem instanceof ApiError)) throw problem;
      setError(problemText(problem));
    }
  }

  async function save(how: "approve" | "wait") {
    setError("");
    form.clearErrors();
    const missing = [
      !known && "phone",
      !farmer && !values.fullName.trim() && "fullName",
      (!farmer || (!isTool && !savedField)) && !villageId && "villageId",
      !service && "serviceId",
      isTool && !values.toolKind && "toolKind",
      ...(isTool ? [] : [!values.crop && "crop", !savedField && !values.label.trim() && "label", !savedField && !(Number(values.enteredArea) > 0) && "enteredArea"]),
      service && !goodAmount && (wholeField ? amount > 500 && "enteredArea" : !((service.billingUnit === "acre" || service.hoursPerAcre) && !values.estimatedQuantity.trim()) && "estimatedQuantity"),
    ].filter((each): each is keyof Values => Boolean(each));
    for (const each of missing) form.setError(each, { message: t(`desk.need.${each}`) });
    if (missing.length > 0) return setError(t("desk.needAll"));
    if (unavailable) return setError(t("fieldErrors.fleet"));
    if (!portions.length) return setError(t("fieldErrors.splitWork"));
    if (how === "approve" && (!chosen || times?.rough)) {
      // On a phone the times are above, out of sight.
      when.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      return setError(t(lost ? "desk.lost" : "desk.pickTime"));
    }
    const slot = how === "approve" ? chosen : null;
    setBusy(how);
    try {
      const saved = await call<DeskResult>("/api/bookings/desk", {
        body: {
          ...(farmer ? { farmerId: farmer.id } : { newFarmer: { fullName: values.fullName, phone: values.phone, villageId } }),
          ...(isTool ? { toolKind: values.toolKind } : { crop: values.crop, ...(savedField ? { fieldId: savedField.id } : { newField: { villageId, label: values.label, enteredArea: values.enteredArea, enteredUnit: unit } }) }),
          serviceId: service!.id, preferredDate: wanted || (slot ? dayOf(slot.startsAt) : day), estimatedQuantity: amount, machines,
          ...(request ? { requestId: request.id } : { channel, startedAgo: secondsSince(openedAt) }), note: values.note.trim() || undefined, said: heard || undefined,
          ...(slot ? { slot: { startsAt: slot.startsAt, hours: times!.hours }, crews: slot.crews.map(({ machineIds, operatorId }) => ({ machineIds, ...(operatorId === null ? {} : { operatorId }) })) } : {}),
        },
      });
      setDone({ ...saved, slot, name: farmer?.fullName ?? values.fullName, phone: values.phone, price: total, work: [service && label(service), t("desk.sum.amount", { amount, unit: t(`khata.unit.${service!.billingUnit}`, { count: amount }) })].join(", "), place: [!isTool && (savedField?.label ?? values.label.trim()), place && label(place)].filter(Boolean).join(", ") });
    } catch (problem) {
      if (!(problem instanceof ApiError)) throw problem;
      const issue = problem.fields.crews ?? problem.fields.machines;
      setError(issue ? t(issue) : problemText(problem));
      for (const [name, text] of Object.entries(problem.fields)) {
        const field = name.split(".").pop()!;
        if (field in values) form.setError(field as keyof Values, { message: t(text) });
      }
      // Someone took that time a moment ago: show what is free now.
      if (problem.status === 409) {
        const now = (await best.refetch()).data;
        if (slot && problem.code === "SLOT_NOT_FREE") {
          setPicked(slot.startsAt);
          // Another machine may do it at the same hour. If none can, the notice under the calendar says so.
          setError(now?.slots.find((each) => each.startsAt === slot.startsAt)?.job ? t("desk.swapped") : "");
        }
      }
    } finally {
      setBusy("");
    }
  }

  if (done) return <Done result={done} onAgain={onAgain} />;

  const label = (item: { name: string; nameHi: string | null }) => villageLabel(item, i18n.language);
  const row = (name: keyof Values, text: string, control: (field: { value: string; onChange: (value: string) => void }) => ReactElement, more: { help?: ReactNode; wide?: boolean } = {}) => (
    <FormField control={form.control} name={name} render={({ field }) => {
      const change = (value: string) => { field.onChange(value); form.clearErrors(name); setError(""); };
      return (
        <FormItem className={`content-start ${more.wide ? "sm:col-span-2" : ""}`}>
          <FormLabel>{text}</FormLabel>
          {control({ value: field.value, onChange: change })}
          {more.help && <FormDescription>{more.help}</FormDescription>}
          <FormMessage />
        </FormItem>
      );
    }} />
  );
  const input = (name: keyof Values, text: string, props: React.ComponentProps<"input"> = {}, more: { help?: ReactNode; wide?: boolean; onValue?: (value: string) => void } = {}) =>
    row(name, text, ({ value, onChange }) => <FormControl><Input name={name} autoComplete="off" className={`${TALL} read-only:bg-canvas`} value={value} onChange={(event) => (more.onValue ?? onChange)(event.target.value)} {...props} /></FormControl>, more);
  const list = (name: keyof Values, text: string, options: { value: string; label: string }[], more: { help?: ReactNode; wide?: boolean; disabled?: boolean; value?: string; onValue?: (value: string) => void } = {}) =>
    row(name, text, ({ value, onChange }) => (
      // The list can report an empty choice while it is being filled in by speech. Nobody can choose that, so it is left out.
      <Select name={name} value={more.value ?? value} disabled={more.disabled ?? false} onValueChange={(next) => next && (more.onValue ?? onChange)(next)}>
        <FormControl><SelectTrigger className={`w-full ${TALL}`}><SelectValue placeholder={t("requests.choose")} /></SelectTrigger></FormControl>
        <SelectContent position="popper">{options.map((each) => <SelectItem key={each.value} value={each.value} className="pointer-coarse:min-h-11">{each.label}</SelectItem>)}</SelectContent>
      </Select>
    ), more);

  const acreWork = service?.billingUnit === "acre";
  const amountBox = service && !wholeField && input("estimatedQuantity", t(`desk.amount.${service.billingUnit}`), { inputMode: "decimal", placeholder: acreWork && acres ? formatAcres(acres) : usualHours ? String(usualHours) : "" },
    acreWork && acres ? { help: t("desk.wholeField", { acres: formatAcres(acres) }) } : usualHours && acres ? { help: t("desk.usualHours", { hours: usualHours, acres: formatAcres(acres) }) } : {});
  // Each machine has a booking and a bill line of its own, and a small one costs the minimum.
  const minimum = Number(price.data?.minimum ?? 0);
  const estimate = portions.reduce((sum, part) => sum + Math.max(Number(rate) * part, minimum), 0);
  const total = rate && goodAmount && portions.length ? formatMoney(estimate.toFixed(2)) : null;
  const askField = !isTool || !farmer;
  const start = chosen ?? null;
  const few = (names: string[]) => names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "");
  const place = savedField ? villages.find((each) => each.id === savedField.villageId) : villages.find((each) => each.id === workVillage);
  const summary: [string, ReactNode, ReactNode?][] = [
    [t("desk.sum.farmer"), farmer?.fullName ?? values.fullName.trim(), values.phone],
    [t("desk.sum.work"), service && label(service), service && goodAmount && [t("desk.sum.amount", { amount, unit: t(`khata.unit.${service.billingUnit}`) }), machines > 1 && t(isTool ? "desk.toolCount" : "desk.machineCount", { count: machines })].filter(Boolean).join(" · ")],
    [t(isTool ? "desk.sum.village" : "desk.sum.field"), isTool ? place && label(place) : (savedField?.label ?? values.label.trim()) || (place && label(place)), !isTool && (savedField || values.label.trim()) && place && label(place)],
    [t("desk.sum.time"), isTool ? dateText(new Date(`${day}T12:00:00+05:30`), i18n.language) : start && `${dateText(new Date(start.startsAt), i18n.language)}, ${timeText(new Date(start.startsAt), i18n.language, clock)}`, start && !times?.rough && t("desk.hours", { count: times!.hours })],
    ...(isTool ? [] : [
      [t("desk.sum.machine"), start && !times?.rough && few(start.crews.map((crew) => crew.machines.join(" + "))), start && !times?.rough && t("desk.drive", { minutes: start.travelMinutes })],
      [t("desk.sum.operator"), start && !times?.rough && few(start.crews.map((crew) => crew.operator).filter((name) => name !== null))],
    ] satisfies [string, ReactNode, ReactNode?][]),
  ];

  const mainButton = isTool
    ? <Button type="submit" size="lg" disabled={unavailable || busy !== ""}>{t(busy === "wait" ? "auth.wait" : "desk.saveTool")}</Button>
    : <Button type="submit" size="lg" disabled={unavailable || busy !== "" || best.isPlaceholderData}><CalendarCheck aria-hidden /> {t(busy === "approve" ? "auth.wait" : "desk.approve")}</Button>;
  const otherButtons = (
    <>
      {!request && <Button type="button" variant="ghost" size="lg" className="text-muted-foreground" disabled={busy !== ""} onClick={() => void saveForLater()}>{t(busy === "later" ? "auth.wait" : "desk.saveLater")}</Button>}
      {!isTool && <Button type="button" variant="outline" size="lg" className="border-input" disabled={unavailable || busy !== ""} onClick={() => void save("wait")}>{t(busy === "wait" ? "auth.wait" : "desk.wait")}</Button>}
    </>
  );
  const problem = error && <Notice tone="bad" role="alert">{error}</Notice>;

  return (
    <div className="grid gap-6 xl:-mb-12">
      <PageHeader title={t(request ? "desk.checkTitle" : "desk.title")} note={t(request ? "desk.checkNote" : "desk.note")}
        {...(request ? { back: { href: "/office/requests", label: t("menu.requests") } } : {})} />
      <FormProvider {...form}>
      <form noValidate onSubmit={(event) => { event.preventDefault(); void save(isTool ? "wait" : "approve"); }}>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_33rem] min-[90rem]:grid-cols-[minmax(0,1fr)_39rem]">
        <Card className="gap-0 self-start overflow-hidden border-border py-0 shadow-none">
          <CardContent className="grid gap-2 bg-canvas px-5 py-3">
            {kept && <Notice tone="info" role="status"><span>{t("desk.kept")} <button type="button" className="min-h-8 font-semibold underline underline-offset-2 pointer-coarse:min-h-11" onClick={onClear}>{t("desk.startAgain")}</button></span></Notice>}
            {request ? (
              <>
                <h2 className="text-sm font-semibold">{t("desk.said")}</h2>
                {request.note ? <p className="whitespace-pre-line">“{request.note}”</p> : !asked && !request.hasVoiceNote && <p className="text-muted">{t("desk.noWords")}</p>}
                {asked?.machines && <p className="font-semibold">{t("ask.part", { machine: asked.machine, machines: asked.machines })}</p>}
                {request.told && (request.told.machines || request.told.time) && (
                  <p className="font-semibold">{[request.told.machines && t(request.told.toolKind ? "desk.toolCount" : "desk.machineCount", { count: request.told.machines }), request.told.time && `${t("requests.toldTime")}: ${t(`requests.times.${request.told.time}`)}`].filter(Boolean).join(" · ")}</p>
                )}
                <p className="text-sm text-muted">{t(asked ? "requests.fromLink" : `requests.channels.${request.told ? "phone_line" : request.channel}`)}, <When at={request.receivedAt} /></p>
                {request.hasVoiceNote && <audio controls preload="none" src={`/api/requests/${request.id}/voice-note`} className="h-10 w-full max-w-sm" />}
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" className="border-input"><a href={`tel:+91${request.callerPhone}`}>{t("requests.callNow")} {request.callerPhone}</a></Button>
                  {request.hasVoiceNote && listens && <Button type="button" variant="outline" className="border-input" disabled={busy !== ""} onClick={() => void readNote(`/api/requests/${request.id}/listen`)}><FileAudio aria-hidden /> {t(busy === "note" ? "speak.thinking" : "desk.fillFromNote")}</Button>}
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="text-sm font-medium">{t("desk.how")}</span>
                  <ToggleGroup type="single" variant="outline" value={channel} aria-label={t("desk.how")} onValueChange={(next) => next && setChannel(next as typeof channel)}>
                    {DESK_CHANNELS.map((each) => <ToggleGroupItem key={each} value={each} className="border-input bg-background px-3 hover:bg-accent data-[state=on]:bg-primary data-[state=on]:text-primary-foreground pointer-coarse:h-11">{t(`desk.from.${each}`)}</ToggleGroupItem>)}
                  </ToggleGroup>
                </div>
                {channel === "call" && <SpeakButton name={t("desk.byVoice")} help={t("desk.speakHelp")} villages={villages} listenAt={listens ? "/api/listen" : undefined} onHeard={fillFrom} />}
                {channel === "whatsapp_voice" && (listens ? (
                  <label className="grid gap-1.5 text-sm">
                    <span className="font-medium">{t("desk.chooseNote")}</span>
                    <Input ref={audio} name="voiceNote" type="file" accept="audio/*" disabled={busy !== ""} onChange={(event) => event.target.files?.[0] && void readNote("/api/listen", event.target.files[0])} className={`max-w-sm cursor-pointer ${TALL}`} />
                    <span role="status" className="text-muted">{t(busy === "note" ? "speak.wait" : "desk.noteLimit")}</span>
                  </label>
                ) : <p className="text-sm text-muted">{t("desk.cannotListen")}</p>)}
              </>
            )}
            {heard && <Notice tone="info" role="status"><span>{t("ask.heard")} <strong className="font-semibold">“{heard}”</strong> {t("desk.checkIt")}</span></Notice>}
          </CardContent>

          <Step number={1} title={t("desk.who")}>
            {request ? input("phone", t("auth.phone"), { type: "tel", readOnly: true })
              : row("phone", t("auth.phone"), ({ value }) => <FormControl><FarmerBox name="phone" label={t("auth.phone")} inputMode="tel" placeholder="9876543210" className={TALL} value={finding || value} onValue={typePhone} onFound={pickFarmer} /></FormControl>)}
            {farmer
              ? input("fullName", t("desk.farmerName"), { value: farmer.fullName, readOnly: true }, { help: <>{t("requests.knownFarmer")}. <Link href={`/office/farmers/${farmer.id}`} className="font-semibold text-brand-700 underline">{t("desk.openFarmer")}</Link></> })
              : known ? input("fullName", t("desk.farmerName"), {}, { help: t("desk.isNew") })
              : row("fullName", t("desk.farmerName"), ({ value, onChange }) => <FormControl><FarmerBox name="fullName" label={t("desk.farmerName")} placeholder={t("desk.searchName")} className={TALL} value={value} onValue={onChange} onFound={pickFarmer} /></FormControl>)}
            {farmer && <FarmerNews key={farmer.id} phone={farmer.phone} farmer={farmer} requestId={request?.id} />}
          </Step>

          <Step number={2} title={t("desk.what")}>
            {list("serviceId", t("desk.service"), services.map((each) => ({ value: String(each.id), label: label(each) })), { onValue: chooseService })}
            {isTool
              ? list("toolKind", t("requests.toolKind"), (["battery_sprayer", "water_pump"] as const).map((each) => ({ value: each, label: t(`requests.tools.${each}`) })))
              : list("crop", t("requests.crop"), (["soybean", "wheat", "other"] as const).map((each) => ({ value: each, label: t(`requests.crops.${each}`) })))}
            {isTool && amountBox}
            {unavailable && <p role="status" className="text-sm text-muted sm:col-span-2">{t("fieldErrors.fleet")}</p>}
            {service && most > 1 && (
              <div role="group" aria-label={t(isTool ? "desk.tools" : "desk.machines")} className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:col-span-2">
                <span className="text-sm font-medium">{t(isTool ? "desk.tools" : "desk.machines")}</span>
                <span className="flex items-center rounded-lg border border-input bg-background">
                  <Button type="button" variant="ghost" size="icon" className="size-9 pointer-coarse:size-11" aria-label={t("ask.fewer")} disabled={machines <= 1} onClick={() => { setValue("machines", String(machines - 1)); setError(""); }}><Minus aria-hidden /></Button>
                  <output aria-live="polite" className="w-8 text-center font-semibold tabular-nums">{machines}</output>
                  <Button type="button" variant="ghost" size="icon" className="size-9 pointer-coarse:size-11" aria-label={t("ask.more")} disabled={machines >= most} onClick={() => { setValue("machines", String(machines + 1)); setError(""); }}><Plus aria-hidden /></Button>
                </span>
                <span className="text-sm text-muted">{t("desk.most", { count: most })}{machines > 1 && !isTool && goodAmount && portions.length > 0 && <> · {t("desk.eachDoes", { amount: [...new Set(portions)].reverse().join("–"), unit: t(`khata.unit.${service.billingUnit}`) })}</>}</span>
              </div>
            )}
          </Step>

          {askField && (
            <Step number={3} title={t(isTool ? "desk.home" : "desk.where")}>
              {!isTool && farmer && farmer.fields.length > 0 && list("fieldId", t("requests.field"), [
                ...farmer.fields.map((each) => ({ value: String(each.id), label: `${each.label} (${formatAcres(each.areaAcres)} ${t("farmers.units.acre")})` })),
                { value: NEW, label: t("desk.newField") },
              ])}
              {(isTool || !savedField) && list("villageId", t("farmers.village"), villages.map((each) => ({ value: String(each.id), label: `${label(each)}, ${each.districtName}` })))}
              {!isTool && !savedField && (
                <>
                  {input("label", t("farmers.fieldName"), { placeholder: t("farmers.fieldNameHint") })}
                  <div className="grid content-start gap-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                      {input("enteredArea", t("desk.fieldSize"), { inputMode: "decimal" })}
                      <ToggleGroup type="single" variant="outline" value={unit} aria-label={t("farmers.unit")} onValueChange={(next) => next && setUnit(next as AreaUnit)} className="mt-5.5">
                        {(["bigha", "acre"] as const).map((each) => <ToggleGroupItem key={each} value={each} className="h-9 border-input bg-background px-2.5 hover:bg-accent data-[state=on]:bg-secondary data-[state=on]:font-semibold data-[state=on]:text-secondary-foreground pointer-coarse:h-11">{t(`farmers.units.${each}`)}</ToggleGroupItem>)}
                      </ToggleGroup>
                    </div>
                    {wholeField && <Button type="button" variant="link" size="sm" className="h-auto justify-self-start p-0 font-normal" onClick={() => { setValue("estimatedQuantity", ""); setPart(true); }}>{t("desk.onlyPart")}</Button>}
                  </div>
                </>
              )}
              {!isTool && amountBox}
            </Step>
          )}

          <div className="grid gap-3 border-t border-border px-5 py-3">
            {row("note", t(isTool ? "desk.noteFor" : "desk.noteForOperator"), ({ value, onChange }) => <FormControl><Textarea name="note" rows={1} maxLength={500} className="min-h-9 bg-surface pointer-coarse:min-h-11" value={value} onChange={(event) => onChange(event.target.value)} /></FormControl>)}
          </div>
        </Card>

        <aside ref={when} aria-label={t("desk.when")} className="scroll-mt-20">
          <div className="grid gap-4 xl:sticky xl:top-4">
            {isTool && <Notice tone="info">{t("desk.toolNote")}</Notice>}
            {best.isError && <Notice tone="bad" role="alert">{best.error instanceof ApiError ? problemText(best.error) : t("api.SERVER_ERROR")}</Notice>}
            <TimePicker today={today} day={day} tool={isTool} times={times} stale={best.isPlaceholderData} chosen={chosen} lost={lost}
              onDay={(next) => goTo(next, "asked")} onMonth={setMonth} onPick={(startsAt) => { setPicked(startsAt); setError(""); }}
              onNext={(startsAt) => { goTo(dayOf(startsAt), "looking"); setPicked(startsAt); }} />
            {looking && wanted && <Notice tone="warn">{t("desk.laterDay")} <button type="button" className={ui.quiet} onClick={() => goTo(wanted, "asked")}>{t("desk.backToDay")}</button></Notice>}
            <Card role="group" aria-label={t("desk.summary")} className="gap-0 overflow-hidden border-border py-0 shadow-none">
              <CardContent className="px-5 py-3">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3" aria-live="polite">
                  {summary.map(([name, value, detail]) => (
                    <div key={name} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{name}</dt>
                      <dd className={`truncate text-sm ${value ? "font-semibold" : "text-muted-foreground"}`}>{value || "–"}</dd>
                      {value && detail && <dd className="truncate text-xs text-muted-foreground">{detail}</dd>}
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
            <div className="flex flex-wrap justify-end gap-2 lg:hidden">{otherButtons}</div>
          </div>
        </aside>
        </div>
        {/* The price and the buttons stay in view. On a phone the lower edge runs under the menu bar, which is taller in Hindi. */}
        <div className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 mt-4 -mx-4 grid gap-2 border-t border-border bg-surface px-4 pt-3 pb-7 lg:bottom-3 lg:mx-0 lg:rounded-xl lg:border lg:px-5 lg:pb-3 lg:shadow-md">
          {problem}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-lg leading-tight font-semibold tabular-nums">{total ?? "–"} {rate && service && <span className="text-xs font-normal text-muted-foreground">{goodAmount && portions.some((part) => Number(rate) * part < minimum) ? t("desk.minimum", { amount: formatMoney(minimum.toFixed(2)) }) : t(`desk.rate.${service.billingUnit}`, { rate: formatMoney(rate) })}</span>}</p>
              <p className="truncate text-xs text-muted-foreground">{service && price.data && !rate ? t("desk.noPrice") : start && !isTool ? `${dateText(new Date(start.startsAt), i18n.language)}, ${timeText(new Date(start.startsAt), i18n.language, clock)}` : t("desk.price")}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <div className="contents max-lg:hidden">{otherButtons}</div>
              {mainButton}
            </div>
          </div>
        </div>
      </form>
      </FormProvider>
    </div>
  );
}

/** One numbered part of the form. */
function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2 border-t border-border px-5 py-3">
      <CardTitle className="flex items-center gap-2.5">
        <Badge variant="secondary" className="size-5 rounded-full p-0 text-xs font-semibold">{number}</Badge>
        <h2 className="font-sans text-sm font-semibold">{title}</h2>
      </CardTitle>
      <div className="grid items-start gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/** The height of our other boxes, and easy to hit with a finger. */
const TALL = "h-9! bg-surface pointer-coarse:h-11!";

/** What was booked, like a receipt: the farmer and the work once, then one line for each machine. */
function Done({ result, onAgain }: { result: Booked; onAgain: () => void }) {
  const { t } = useTranslation();
  const { slot, phone, ids } = result;
  const facts: [string, ReactNode][] = [
    [t("desk.sum.farmer"), <>{result.name}<span className="block font-normal text-muted">{phone}</span></>],
    [t("desk.sum.work"), result.work],
    [t("desk.sum.field"), result.place],
    ...(slot ? [[t("desk.time"), <When key="at" at={slot.startsAt} />] satisfies [string, ReactNode]]
      : result.queuePosition === null ? [] : [[t("desk.placeName"), result.queuePosition] satisfies [string, ReactNode]]),
    [t("desk.price"), result.price ?? "–"],
  ];
  return (
    <div className="grid gap-6">
      <PageHeader title={t(slot ? "desk.doneTitle" : "desk.waitTitle")} note={t(slot ? "desk.doneNote" : "desk.waitNote", { name: result.name })}
        actions={<button type="button" className={ui.primary} onClick={onAgain}><Plus aria-hidden size={18} /> {t("desk.another")}</button>} />
      <Card className="max-w-4xl gap-0 overflow-hidden border-border py-0 shadow-none" role="status">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 md:grid-cols-5">
          {facts.map(([name, value]) => value && <div key={name} className="min-w-0"><dt className="text-xs text-muted">{name}</dt><dd className="mt-0.5 text-sm font-semibold break-words">{value}</dd></div>)}
        </dl>
        <ul className="border-t border-border">
          {ids.map((id, i) => (
            <li key={id} className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-border px-5 py-2.5 text-sm last:border-b-0">
              <span className="w-28 font-semibold">{t("desk.number", { id })}</span>
              <span className="min-w-0 flex-1">{slot ? <>{slot.crews[i]?.machines.join(" + ")}{slot.crews[i]?.operator && <span className="text-muted"> · {slot.crews[i].operator}</span>}</> : <span className="text-muted">{t("desk.inList")}</span>}</span>
              <Link href={boardLink(id, slot?.startsAt ?? null)} className="inline-flex items-center font-semibold text-brand-700 hover:underline pointer-coarse:min-h-11">{t(slot ? "desk.seeOnBoard" : "desk.seeInList")}</Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2 border-t border-border bg-canvas px-5 py-3">
          <Link href={`/office/messages?find=${phone}`} className={ui.secondary}><MessageSquare aria-hidden size={17} /> {t("desk.send")}</Link>
          <a href={`tel:+91${phone}`} className={ui.secondary}><Phone aria-hidden size={17} /> {t("board.callFarmer")}</a>
          <a href={result.farmerPage} target="_blank" rel="noreferrer" className={ui.secondary}><Smartphone aria-hidden size={17} /> {t("desk.farmerSees")}</a>
        </div>
      </Card>
    </div>
  );
}

/** 45 seconds, 12 minutes, 5 hours or 3 days, in words. */
export function waitText(t: (key: string, values: { count: number }) => string, seconds: number): string {
  const [unit, size] = seconds < 60 ? (["seconds", 1] as const) : seconds < 3_600 ? (["minutes", 60] as const) : seconds < 172_800 ? (["hours", 3_600] as const) : (["days", 86_400] as const);
  return t(`desk.wait_${unit}`, { count: Math.round(seconds / size) });
}
