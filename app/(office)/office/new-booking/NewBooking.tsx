"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarCheck, FileAudio, MessageSquare, Smartphone } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Notice, PageHeader, Section, Segments } from "@/components/kit";
import { SpeakButton } from "@/components/SpeakButton";
import { Form as FormProvider, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import { formatAcres, previewAcres, type AreaUnit } from "@/shared/format";
import { DESK_CHANNELS, type DeskResult, type Listened, type Suggestion, type Times } from "@/shared/schemas/desk";
import { mobileDigits, PHONE_PATTERN, type FarmerLookupResult, type VillageItem } from "@/shared/schemas/farmers";
import type { RequestItem, ServiceOption } from "@/shared/schemas/requests";
import { amountIn, understand } from "@/shared/spoken";
import { villageLabel } from "../farmers/VillagePicker";
import { dayOf, TimePicker } from "./TimePicker";

type Farmer = NonNullable<FarmerLookupResult["farmer"]>;
type Props = {
  request: RequestItem | null; phone: string; farmer: Farmer | null; services: ServiceOption[]; villages: VillageItem[]; today: string; listens: boolean;
};

/** What staff type or choose. Ids are text here, because that is what a list gives back. */
type Values = {
  phone: string; fullName: string; villageId: string; serviceId: string; toolKind: string; fieldId: string;
  label: string; enteredArea: string; crop: string; estimatedQuantity: string; note: string;
};
const NEW = "new";
/** Someone else may book while this form is open, so the times are read again this often. */
const FRESH = 10_000;

const secondsSince = (time: number) => Math.round((Date.now() - time) / 1000);

export function NewBooking(props: Props) {
  const { t } = useTranslation();
  // A new number clears the whole form for the next call.
  const [round, setRound] = useState(0);
  const [used, setUsed] = useState(false);
  const handled = props.request && (props.request.status === "booked" || props.request.status === "declined");
  const again = () => { setUsed(true); setRound(round + 1); };
  if (handled && !used)
    return (
      <div className="grid gap-6">
        <PageHeader title={t("desk.title")} back={{ href: "/office/requests", label: t("menu.requests") }} />
        <Notice tone="info">{t("api.REQUEST_HANDLED")} <button type="button" className={ui.ghost} onClick={again}>{t("desk.another")}</button></Notice>
      </div>
    );
  return <Form key={round} {...props} {...(used ? { request: null, phone: "", farmer: null } : {})} onAgain={again} />;
}

function Form({ request, phone: startPhone, farmer: startFarmer, services, villages, today, listens, onAgain }: Props & { onAgain: () => void }) {
  const { t, i18n } = useTranslation();
  const asked = request?.asked ?? null;
  // What the farmer said is in the note, so nobody asks twice.
  const [said] = useState(() => {
    const found = request?.note ? understand(request.note, villages) : {};
    const day = found.inDays === undefined ? "" : indiaDay(Date.parse(request!.receivedAt) + found.inDays * 86_400_000);
    return { ...found, day: day >= today ? day : "" };
  });
  const serviceOf = (code: string | undefined) => services.find((service) => service.code === code);
  const bighaOf = (villageId: number | undefined) => villages.find((village) => village.id === villageId)?.acresPerBigha;

  const [openedAt] = useState(() => Date.now());
  const [channel, setChannel] = useState<(typeof DESK_CHANNELS)[number]>("call");
  const [farmer, setFarmer] = useState(startFarmer);
  const [unit, setUnit] = useState<AreaUnit>(said.quantity?.unit === "acre" ? "acre" : "bigha");
  const form = useForm<Values>({
    defaultValues: (() => {
      const field = asked ? asked.fieldId : startFarmer?.fields[0]?.id;
      const work = services.find((each) => each.id === request?.rentalServiceId) ?? serviceOf(said.serviceCode);
      const size = said.quantity?.unit === "bigha" || said.quantity?.unit === "acre" ? String(said.quantity.amount) : "";
      return {
        phone: startPhone, fullName: "", villageId: String(startFarmer?.villageId ?? said.villageId ?? ""), serviceId: String(work?.id ?? ""),
        toolKind: asked?.toolKind ?? said.toolKind ?? "", fieldId: String(field ?? NEW), label: "",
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
  const [wanted, setWanted] = useState(asked && asked.preferredDate >= today ? asked.preferredDate : said.day);
  // A later day that is only looked at, because the day they asked for is full.
  const [looking, setLooking] = useState("");
  const [month, setMonth] = useState("");
  const [picked, setPicked] = useState("");
  const [heard, setHeard] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState<(DeskResult & { slot: Suggestion["job"]; name: string }) | null>(null);
  const audio = useRef<HTMLInputElement>(null);

  const known = PHONE_PATTERN.test(values.phone);
  const service = services.find((each) => String(each.id) === values.serviceId);
  const isTool = service?.isTakeHome ?? false;
  const savedField = farmer?.fields.find((each) => String(each.id) === values.fieldId);
  const villageId = Number(values.villageId) || undefined;
  const workVillage = isTool ? (farmer?.villageId ?? villageId) : (savedField?.villageId ?? villageId);
  const acres = savedField?.areaAcres ?? previewAcres(values.enteredArea, unit, bighaOf(villageId));
  const amount = Number(values.estimatedQuantity.trim() || (service?.billingUnit === "acre" ? acres : "") || 0);
  const goodAmount = amount > 0 && amount <= 500;

  // Free times show from the start, like any booking page. Each detail that is filled in makes them exact.
  const job = {
    ...(service && { serviceId: String(service.id) }), ...(workVillage && { villageId: String(workVillage) }),
    ...(service && goodAmount && { quantity: String(amount) }), ...(values.crop && { crop: values.crop }),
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
  const chosen = best.isError ? null : picked ? picks : times?.rough ? null : (times?.slots.find((slot) => slot.job)?.job ?? null);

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
  function chooseService(next: string) {
    if (services.find((each) => String(each.id) === next)?.billingUnit !== service?.billingUnit) setValue("estimatedQuantity", "");
    setValue("serviceId", next);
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
    if (!request) setValue("note", found.heard);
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
      service && !goodAmount && !(service.billingUnit === "acre" && !values.estimatedQuantity.trim()) && "estimatedQuantity",
    ].filter((each): each is keyof Values => Boolean(each));
    for (const each of missing) form.setError(each, { message: t(`desk.need.${each}`) });
    if (missing.length > 0) return setError(t("desk.needAll"));
    if (how === "approve" && (!chosen || times?.rough)) return setError(t(lost ? "desk.lost" : "desk.pickTime"));
    const slot = how === "approve" ? chosen : null;
    setBusy(how);
    try {
      const saved = await call<DeskResult>("/api/bookings/desk", {
        body: {
          ...(farmer ? { farmerId: farmer.id } : { newFarmer: { fullName: values.fullName, phone: values.phone, villageId } }),
          ...(isTool ? { toolKind: values.toolKind } : { crop: values.crop, ...(savedField ? { fieldId: savedField.id } : { newField: { villageId, label: values.label, enteredArea: values.enteredArea, enteredUnit: unit } }) }),
          serviceId: service!.id, preferredDate: wanted || (slot ? dayOf(slot.startsAt) : day), estimatedQuantity: amount,
          ...(request ? { requestId: request.id } : { channel, startedAgo: secondsSince(openedAt), note: values.note.trim() || undefined }),
          ...(slot ? { slot: { startsAt: slot.startsAt, hours: times!.hours, machineIds: slot.machineIds, ...(slot.operatorId === null ? {} : { operatorId: slot.operatorId }) } } : {}),
        },
      });
      setDone({ ...saved, slot, name: farmer?.fullName ?? values.fullName });
    } catch (problem) {
      if (!(problem instanceof ApiError)) throw problem;
      setError(problemText(problem));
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

  return (
    <div className="grid gap-8">
      <PageHeader title={t(request ? "desk.checkTitle" : "desk.title")} note={t(request ? "desk.checkNote" : "desk.note")}
        {...(request ? { back: { href: "/office/requests", label: t("menu.requests") } } : {})} />
      <FormProvider {...form}>
      <form noValidate className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_33rem] xl:gap-8 min-[90rem]:grid-cols-[minmax(0,1fr)_39rem]" onSubmit={(event) => { event.preventDefault(); void save(isTool ? "wait" : "approve"); }}>
        <div className="grid content-start gap-7">
          {request ? (
            <Section title={t("desk.said")}>
              <div className="grid gap-3 rounded-lg bg-canvas px-4 py-3">
                {request.note ? <p className="whitespace-pre-line">“{request.note}”</p> : !asked && !request.hasVoiceNote && <p className="text-muted">{t("desk.noWords")}</p>}
                {asked?.machines && <p className="font-semibold">{t("ask.part", { machine: asked.machine, machines: asked.machines })}</p>}
                <p className="text-sm text-muted">{t(asked ? "requests.fromLink" : `requests.channels.${request.channel}`)}, <When at={request.receivedAt} /></p>
                {request.hasVoiceNote && <audio controls preload="none" src={`/api/requests/${request.id}/voice-note`} className="h-10 w-full max-w-sm" />}
                <div className="flex flex-wrap gap-2">
                  <a href={`tel:+91${request.callerPhone}`} className={ui.secondary}>{t("requests.callNow")} {request.callerPhone}</a>
                  {request.hasVoiceNote && listens && <button type="button" className={ui.secondary} disabled={busy !== ""} onClick={() => void readNote(`/api/requests/${request.id}/listen`)}><FileAudio aria-hidden size={17} /> {t(busy === "note" ? "speak.thinking" : "desk.fillFromNote")}</button>}
                </div>
              </div>
            </Section>
          ) : (
            <Section title={t("desk.how")}>
              <div className="grid justify-items-start gap-4">
                <Segments label={t("desk.how")} value={channel} items={DESK_CHANNELS.map((each) => ({ value: each, label: t(`requests.channels.${each}`) }))} onSelect={setChannel} />
                {channel === "call" && <SpeakButton help={t("desk.speakHelp")} villages={villages} listenAt={listens ? "/api/listen" : undefined} onHeard={fillFrom} />}
                {channel === "whatsapp_voice" && (listens ? (
                  <label className="block text-sm font-medium">
                    <span className="mb-1.5 block">{t("desk.chooseNote")}</span>
                    <input ref={audio} name="voiceNote" type="file" accept="audio/*" disabled={busy !== ""} onChange={(event) => event.target.files?.[0] && void readNote("/api/listen", event.target.files[0])}
                      className="block w-full cursor-pointer text-sm font-normal text-muted file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-line-strong file:bg-surface file:px-4 file:font-semibold file:text-ink pointer-coarse:file:min-h-11" />
                    <span role="status" className="mt-1.5 block font-normal text-muted">{t(busy === "note" ? "speak.wait" : "desk.noteLimit")}</span>
                  </label>
                ) : <p className="text-sm text-muted">{t("desk.cannotListen")}</p>)}
              </div>
            </Section>
          )}
          {heard && <Notice tone="info" role="status"><span>{t("ask.heard")} <strong className="font-semibold">“{heard}”</strong> {t("desk.checkIt")}</span></Notice>}

          <Section title={t("desk.who")}>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              {input("phone", t("auth.phone"), { type: "tel", inputMode: "numeric", placeholder: "9876543210", readOnly: request !== null }, { onValue: (value) => { form.clearErrors("phone"); void changePhone(value); } })}
              {farmer
                ? input("fullName", t("farmers.name"), { value: farmer.fullName, readOnly: true }, { help: <>{t("requests.knownFarmer")}, {label({ name: farmer.villageName, nameHi: farmer.villageNameHi })}. <Link href={`/office/farmers/${farmer.id}`} className="font-semibold text-brand-700 underline">{t("desk.openFarmer")}</Link></> })
                : input("fullName", t("farmers.name"), {}, known ? { help: t("desk.isNew") } : {})}
            </div>
          </Section>

          <Section title={t("desk.what")}>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              {list("serviceId", t("requests.service"), services.map((each) => ({ value: String(each.id), label: label(each) })), { onValue: chooseService })}
              {isTool
                ? list("toolKind", t("requests.toolKind"), (["battery_sprayer", "water_pump"] as const).map((each) => ({ value: each, label: t(`requests.tools.${each}`) })))
                : list("crop", t("requests.crop"), (["soybean", "wheat", "other"] as const).map((each) => ({ value: each, label: t(`requests.crops.${each}`) })))}
              {input("estimatedQuantity", service ? t("requests.quantity", { unit: t(`khata.unit.${service.billingUnit}`) }) : t("desk.howMuch"),
                { inputMode: "decimal", disabled: !service, placeholder: service ? "" : t("desk.workFirst") },
                service?.billingUnit === "acre" && !values.estimatedQuantity.trim() && acres ? { help: t("desk.wholeField", { acres: formatAcres(acres) }) } : {})}
            </div>
          </Section>

          <Section title={t(isTool ? "desk.home" : "desk.where")}>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              {!isTool && farmer && farmer.fields.length > 0 && list("fieldId", t("requests.field"), [
                ...farmer.fields.map((each) => ({ value: String(each.id), label: `${each.label} (${formatAcres(each.areaAcres)} ${t("farmers.units.acre")})` })),
                { value: NEW, label: t("desk.newField") },
              ])}
              {list("villageId", t("farmers.village"), villages.map((each) => ({ value: String(each.id), label: `${label(each)}, ${each.districtName}` })),
                isTool ? (farmer ? { value: String(farmer.villageId), disabled: true } : {}) : savedField ? { value: String(savedField.villageId), disabled: true } : {})}
              {!isTool && !savedField && (
                <>
                  {input("label", t("farmers.fieldName"), { placeholder: t("farmers.fieldNameHint") })}
                  <div className="flex items-start gap-2">
                    <div className="flex-1">{input("enteredArea", t("farmers.area"), { inputMode: "decimal" })}</div>
                    <div className="grid content-start gap-1"><span aria-hidden className="text-sm leading-none font-medium">{t("farmers.unit")}</span><Segments label={t("farmers.unit")} value={unit} items={(["bigha", "acre"] as const).map((each) => ({ value: each, label: t(`farmers.units.${each}`) }))} onSelect={setUnit} /></div>
                  </div>
                </>
              )}
              {!request && row("note", t("requests.note"), ({ value, onChange }) => <FormControl><Textarea name="note" maxLength={500} className="bg-surface" value={value} onChange={(event) => onChange(event.target.value)} /></FormControl>, { wide: true })}
            </div>
          </Section>
        </div>

        <aside aria-label={t("desk.when")} className="xl:border-l xl:border-line xl:pl-8">
          <div className="grid gap-4 xl:sticky xl:top-4">
            <h2>{t(isTool ? "desk.toolTitle" : "desk.when")}</h2>
            {isTool && <p className="text-muted">{t("desk.toolNote")}</p>}
            {best.isError && <Notice tone="bad" role="alert">{best.error instanceof ApiError ? problemText(best.error) : t("api.SERVER_ERROR")}</Notice>}
            <TimePicker today={today} day={day} tool={isTool} times={times} stale={best.isPlaceholderData} chosen={chosen} lost={lost}
              onDay={(next) => goTo(next, "asked")} onMonth={setMonth} onPick={(startsAt) => { setPicked(startsAt); setError(""); }}
              onNext={(startsAt) => { goTo(dayOf(startsAt), "looking"); setPicked(startsAt); }} />
            {looking && wanted && <Notice tone="warn">{t("desk.laterDay")} <button type="button" className={ui.quiet} onClick={() => goTo(wanted, "asked")}>{t("desk.backToDay")}</button></Notice>}
            {error && <Notice tone="bad" role="alert">{error}</Notice>}
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {!isTool && <button type="submit" className={`${ui.primary} min-h-12! flex-1 text-base! max-sm:w-full max-sm:flex-none`} disabled={busy !== "" || best.isPlaceholderData}><CalendarCheck aria-hidden size={19} /> {t(busy === "approve" ? "auth.wait" : "desk.approve")}</button>}
              <button type="button" className={`${isTool ? ui.primary : ui.secondary} min-h-12!`} disabled={busy !== ""} onClick={() => void save("wait")}>{t(busy === "wait" ? "auth.wait" : isTool ? "desk.saveTool" : "desk.wait")}</button>
              <p className="w-full text-sm text-muted">{t("desk.after")}</p>
            </div>
          </div>
        </aside>
      </form>
      </FormProvider>
    </div>
  );
}

/** The height of our other boxes, and easy to hit with a finger. */
const TALL = "h-10! bg-surface pointer-coarse:h-11!";

function Done({ result, onAgain }: { result: DeskResult & { slot: Suggestion["job"]; name: string }; onAgain: () => void }) {
  const { t } = useTranslation();
  const { slot } = result;
  return (
    <div className="grid gap-8">
      <PageHeader title={t(slot ? "desk.doneTitle" : "desk.waitTitle", { name: result.name })} note={t("desk.number", { id: result.id })} />
      <div className="grid max-w-3xl gap-6" role="status">
        {slot ? (
          <dl className="stats">
            <div><dt>{t("desk.time")}</dt><dd className="value mt-1 text-2xl!"><When at={slot.startsAt} /></dd></div>
            <div><dt>{t("desk.machine")}</dt><dd className="value mt-1 text-2xl!">{slot.machines.join(" + ")}</dd>{slot.operator && <dd className="mt-0.5 text-sm">{slot.operator}</dd>}</div>
            <div><dt>{t("desk.took")}</dt><dd className="value mt-1 text-2xl!">{waitText(t, result.waitedSeconds)}</dd><dd className="mt-0.5 text-sm">{t("desk.tookNote")}</dd></div>
          </dl>
        ) : (
          <p>{result.queuePosition ? t("desk.place", { place: result.queuePosition }) : t("desk.saved")}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={ui.primary} onClick={onAgain}>{t("desk.another")}</button>
          <Link href="/office/messages" className={ui.secondary}><MessageSquare aria-hidden size={17} /> {t("desk.send")}</Link>
          <a href={result.farmerPage} target="_blank" rel="noreferrer" className={ui.secondary}><Smartphone aria-hidden size={17} /> {t("desk.farmerSees")}</a>
          <Link href={slot ? "/office/board" : "/office/board?view=queue"} className={ui.secondary}>{t("menu.board")}</Link>
        </div>
      </div>
    </div>
  );
}

/** 45 seconds, 12 minutes, 5 hours or 3 days, in words. */
export function waitText(t: (key: string, values: { count: number }) => string, seconds: number): string {
  const [unit, size] = seconds < 60 ? (["seconds", 1] as const) : seconds < 3_600 ? (["minutes", 60] as const) : seconds < 172_800 ? (["hours", 3_600] as const) : (["days", 86_400] as const);
  return t(`desk.wait_${unit}`, { count: Math.round(seconds / size) });
}
