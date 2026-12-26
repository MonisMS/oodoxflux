"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, Clock, FileAudio, MapPin, MessageSquare, Smartphone, Tractor, UserRound } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Notice, PageHeader, Section, Segments } from "@/components/kit";
import { SpeakButton } from "@/components/SpeakButton";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import { formatAcres, previewAcres, type AreaUnit } from "@/shared/format";
import { DESK_CHANNELS, type DeskResult, type Listened, type Suggestion } from "@/shared/schemas/desk";
import { mobileDigits, PHONE_PATTERN, type FarmerLookupResult, type VillageItem } from "@/shared/schemas/farmers";
import type { RequestItem, ServiceOption } from "@/shared/schemas/requests";
import { amountIn, understand } from "@/shared/spoken";
import { VillagePicker, villageLabel } from "../farmers/VillagePicker";

type Farmer = NonNullable<FarmerLookupResult["farmer"]>;
type Props = {
  request: RequestItem | null; phone: string; farmer: Farmer | null; services: ServiceOption[]; villages: VillageItem[]; today: string; listens: boolean;
};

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
  const firstField = asked ? asked.fieldId : startFarmer?.fields[0]?.id;
  const bighaOf = (villageId: number | "" | undefined) => villages.find((village) => village.id === villageId)?.acresPerBigha;

  const [openedAt] = useState(() => Date.now());
  const [channel, setChannel] = useState<(typeof DESK_CHANNELS)[number]>("call");
  const [phone, setPhone] = useState(startPhone);
  const [farmer, setFarmer] = useState(startFarmer);
  const [fullName, setFullName] = useState("");
  const [villageId, setVillageId] = useState<number | "">(startFarmer?.villageId ?? said.villageId ?? "");
  const [serviceId, setServiceId] = useState<number | "">(request?.rentalServiceId ?? serviceOf(said.serviceCode)?.id ?? "");
  const service = services.find((each) => each.id === serviceId);
  const [toolKind, setToolKind] = useState<string>(asked?.toolKind ?? said.toolKind ?? "");
  const [fieldId, setFieldId] = useState<number | "new">(firstField ?? "new");
  const [label, setLabel] = useState("");
  // For a new field, the size that was said is the size of the field.
  const [area, setArea] = useState(said.quantity?.unit === "bigha" || said.quantity?.unit === "acre" ? String(said.quantity.amount) : "");
  const [unit, setUnit] = useState<AreaUnit>(said.quantity?.unit === "acre" ? "acre" : "bigha");
  const [crop, setCrop] = useState<string>(asked?.crop ?? said.crop ?? "");
  const [quantity, setQuantity] = useState(() =>
    asked?.estimatedQuantity !== undefined
      ? String(asked.estimatedQuantity)
      : ((service && amountIn(said.quantity, service.billingUnit, bighaOf(startFarmer?.fields.find((f) => f.id === firstField)?.villageId))) ?? ""),
  );
  const [day, setDay] = useState(asked && asked.preferredDate >= today ? asked.preferredDate : said.day || today);
  const [note, setNote] = useState("");
  const [heard, setHeard] = useState("");
  const [later, setLater] = useState<{ key: string; at: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState<(DeskResult & { slot: Suggestion["job"]; name: string }) | null>(null);
  const lookups = useRef(0);
  const audio = useRef<HTMLInputElement>(null);

  const known = PHONE_PATTERN.test(phone);
  const isTool = service?.isTakeHome ?? false;
  const savedField = farmer?.fields.find((each) => each.id === fieldId);
  const workVillage = savedField?.villageId ?? villageId;
  const acres = savedField?.areaAcres ?? previewAcres(area, unit, bighaOf(villageId));
  const amount = Number(quantity.trim() || (service?.billingUnit === "acre" ? acres : "") || 0);
  const goodAmount = amount > 0 && amount <= 500;

  const wanted = { serviceId, villageId: workVillage, crop: crop || undefined, quantity: amount, preferredDate: day };
  const key = JSON.stringify(wanted);
  const after = later?.key === key ? later.at : undefined;
  const best = useQuery({
    queryKey: ["suggest", key, after],
    queryFn: () => call<Suggestion>("/api/bookings/suggest", { body: { ...wanted, after } }),
    enabled: !done && Boolean(service && !isTool && workVillage && goodAmount && crop && day >= today),
    staleTime: 0,
    refetchInterval: 60_000,
  });
  const job = best.data?.job ?? null;

  async function changePhone(value: string) {
    const digits = mobileDigits(value);
    const turn = ++lookups.current;
    setPhone(digits);
    const found = PHONE_PATTERN.test(digits) ? (await call<FarmerLookupResult>(`/api/farmers/lookup?phone=${digits}`).catch(() => ({ farmer: null }))).farmer : null;
    if (turn !== lookups.current) return;
    if (found || farmer) {
      setFarmer(found);
      setFieldId(found?.fields[0]?.id ?? "new");
      if (found) setVillageId(found.villageId);
    }
  }
  function chooseService(next: number | "") {
    if (services.find((each) => each.id === next)?.billingUnit !== service?.billingUnit) setQuantity("");
    setServiceId(next);
  }
  function fillFrom(found: Listened) {
    const work = serviceOf(found.serviceCode) ?? service;
    if (!request && found.phone) void changePhone(found.phone);
    if (found.fullName) setFullName(found.fullName);
    if (found.villageId && !farmer) setVillageId(found.villageId);
    if (serviceOf(found.serviceCode)) chooseService(serviceOf(found.serviceCode)!.id);
    if (found.toolKind) setToolKind(found.toolKind);
    if (found.crop) setCrop(found.crop);
    if (found.fieldId && farmer?.fields.some((each) => each.id === found.fieldId)) setFieldId(found.fieldId);
    if (found.inDays !== undefined) setDay(indiaDay(Date.parse(`${today}T12:00:00+05:30`) + found.inDays * 86_400_000));
    const size = work && amountIn(found.quantity, work.billingUnit, bighaOf(savedField?.villageId ?? found.villageId ?? villageId));
    if (size) setQuantity(size);
    // For a new field, the size that was said is the size of the field.
    if (!savedField && (found.quantity?.unit === "bigha" || found.quantity?.unit === "acre")) {
      setArea(String(found.quantity.amount));
      setUnit(found.quantity.unit);
    }
    setHeard(found.heard);
    if (!request) setNote(found.heard);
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
    const missing = [
      !known && "phone",
      ...(known && !farmer ? [!fullName.trim() && "fullName"] : []),
      (!farmer || (!isTool && !savedField)) && !villageId && "villageId",
      !service && "serviceId",
      ...(service && isTool ? [!toolKind && "toolKind"] : []),
      ...(service && !isTool ? [!savedField && !label.trim() && "label", !savedField && !(Number(area) > 0) && "enteredArea", !crop && "crop"] : []),
      service && !goodAmount && !(service.billingUnit === "acre" && !quantity.trim()) && "estimatedQuantity",
      !(day >= today) && "preferredDate",
    ].filter((each): each is string => Boolean(each));
    setFields(Object.fromEntries(missing.map((each) => [each, t(`desk.need.${each}`)])));
    if (missing.length > 0) return setError(t("desk.needAll"));
    if (how === "approve" && !job) return;
    setBusy(how);
    try {
      const saved = await call<DeskResult>("/api/bookings/desk", {
        body: {
          ...(farmer ? { farmerId: farmer.id } : { newFarmer: { fullName, phone, villageId } }),
          ...(isTool ? { toolKind } : { crop, ...(savedField ? { fieldId: savedField.id } : { newField: { villageId, label, enteredArea: area, enteredUnit: unit } }) }),
          serviceId, preferredDate: day, estimatedQuantity: amount,
          ...(request ? { requestId: request.id } : { channel, startedAgo: secondsSince(openedAt), note: note.trim() || undefined }),
          ...(how === "approve" && job
            ? { slot: { startsAt: job.startsAt, hours: best.data!.hours, machineIds: job.machineIds, ...(job.operatorId === null ? {} : { operatorId: job.operatorId }) } }
            : {}),
        },
      });
      setDone({ ...saved, slot: how === "approve" ? job : null, name: farmer?.fullName ?? fullName });
    } catch (problem) {
      if (!(problem instanceof ApiError)) throw problem;
      setError(problemText(problem));
      setFields(Object.fromEntries(Object.entries(problem.fields).map(([name, text]) => [name.split(".").pop()!, t(text)])));
      // Someone took that time a moment ago: show the next best one.
      if (problem.status === 409) void best.refetch();
    } finally {
      setBusy("");
    }
  }

  if (done) return <Done result={done} onAgain={onAgain} />;

  const name = (item: { name: string; nameHi: string }) => (i18n.language === "hi" && item.nameHi) || item.name;
  const wrong = (field: string) => fields[field] && <span className="mt-1 block text-sm text-danger">{fields[field]}</span>;
  const box = (field: string) => ({ name: field, className: ui.input, "aria-invalid": Boolean(fields[field]) });
  const row = (text: string, field: string, input: ReactNode, wide = false) => (
    <label className={`block text-sm font-medium ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1.5 block">{text}</span>
      {input}
      {wrong(field)}
    </label>
  );
  const villageRow = (
    <div className="text-sm font-medium">
      <label htmlFor="desk-village" className="mb-1.5 block">{t("farmers.village")}</label>
      <VillagePicker id="desk-village" villages={villages} value={villageId} onChange={setVillageId} invalid={Boolean(fields.villageId)} />
      {wrong("villageId")}
    </div>
  );
  return (
    <div className="grid gap-8">
      <PageHeader title={t(request ? "desk.checkTitle" : "desk.title")} note={t(request ? "desk.checkNote" : "desk.note")}
        {...(request ? { back: { href: "/office/requests", label: t("menu.requests") } } : {})} />
      <form noValidate className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_24rem] xl:gap-8" onSubmit={(event) => { event.preventDefault(); void save(isTool || !job ? "wait" : "approve"); }}>
        <div className="grid max-w-3xl gap-8">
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
                {channel === "whatsapp_voice" && listens && (
                  <label className="block text-sm font-medium">
                    <span className="mb-1.5 block">{t("desk.chooseNote")}</span>
                    <input ref={audio} name="voiceNote" type="file" accept="audio/*" disabled={busy !== ""} onChange={(event) => event.target.files?.[0] && void readNote("/api/listen", event.target.files[0])}
                      className="block w-full cursor-pointer text-sm font-normal text-muted file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-line-strong file:bg-surface file:px-4 file:font-semibold file:text-ink pointer-coarse:file:min-h-11" />
                    {busy === "note" && <span role="status" className="mt-1.5 block font-normal text-muted">{t("speak.wait")}</span>}
                  </label>
                )}
                <SpeakButton help={t("speak.requestHelp")} villages={villages} listenAt={listens ? "/api/listen" : undefined} onHeard={fillFrom} />
              </div>
            </Section>
          )}
          {heard && <Notice tone="info" role="status"><span>{t("ask.heard")} <strong className="font-semibold">“{heard}”</strong> {t("desk.checkIt")}</span></Notice>}

          <Section title={t("desk.who")}>
            <div className="grid gap-4 sm:grid-cols-2">
              {row(t("auth.phone"), "phone", <input {...box("phone")} type="tel" inputMode="numeric" autoComplete="off" value={phone} readOnly={request !== null} onChange={(event) => void changePhone(event.target.value)} placeholder="9876543210" />)}
              {farmer ? (
                <div className="flex items-end">
                  <p className="flex min-h-10 w-full items-center gap-2 rounded-lg bg-brand-50 px-3 text-sm text-brand-800"><UserRound aria-hidden size={17} className="shrink-0" />
                    <span><Link href={`/office/farmers/${farmer.id}`} className="font-semibold underline">{farmer.fullName}</Link>, {villageLabel({ name: farmer.villageName, nameHi: farmer.villageNameHi }, i18n.language)}</span>
                  </p>
                </div>
              ) : known ? (
                <>
                  {row(t("desk.newName"), "fullName", <input {...box("fullName")} autoComplete="off" value={fullName} onChange={(event) => setFullName(event.target.value)} />)}
                  {villageRow}
                </>
              ) : null}
            </div>
          </Section>

          <Section title={t("desk.what")}>
            <div className="grid gap-4 sm:grid-cols-2">
              {row(t("requests.service"), "serviceId",
                <select {...box("serviceId")} value={String(serviceId)} onChange={(event) => chooseService(event.target.value ? Number(event.target.value) : "")}>
                  <option value="">{t("requests.choose")}</option>
                  {services.map((each) => <option key={each.id} value={each.id}>{name(each)}</option>)}
                </select>)}
              {row(t("requests.preferredDate"), "preferredDate", <input {...box("preferredDate")} type="date" min={today} value={day} onChange={(event) => setDay(event.target.value)} />)}
              {service && isTool && row(t("requests.toolKind"), "toolKind",
                <select {...box("toolKind")} value={toolKind} onChange={(event) => setToolKind(event.target.value)}>
                  <option value="">{t("requests.choose")}</option>
                  {(["battery_sprayer", "water_pump"] as const).map((each) => <option key={each} value={each}>{t(`requests.tools.${each}`)}</option>)}
                </select>)}
              {service && !isTool && (
                <>
                  {farmer && farmer.fields.length > 0 && row(t("requests.field"), "fieldId",
                    <select {...box("fieldId")} value={String(fieldId)} onChange={(event) => setFieldId(event.target.value === "new" ? "new" : Number(event.target.value))}>
                      {farmer.fields.map((each) => <option key={each.id} value={each.id}>{each.label} ({formatAcres(each.areaAcres)} {t("farmers.units.acre")}, {villageLabel({ name: each.villageName, nameHi: each.villageNameHi }, i18n.language)})</option>)}
                      <option value="new">{t("desk.newField")}</option>
                    </select>, true)}
                  {!savedField && (
                    <>
                      {row(t("farmers.fieldName"), "label", <input {...box("label")} autoComplete="off" value={label} placeholder={t("farmers.fieldNameHint")} onChange={(event) => setLabel(event.target.value)} />)}
                      {farmer && villageRow}
                      <div className="flex items-start gap-2">
                        <div className="flex-1">{row(t("farmers.area"), "enteredArea", <input {...box("enteredArea")} inputMode="decimal" autoComplete="off" value={area} onChange={(event) => setArea(event.target.value)} />)}</div>
                        <div className="pt-6.5"><Segments label={t("farmers.unit")} value={unit} items={(["bigha", "acre"] as const).map((each) => ({ value: each, label: t(`farmers.units.${each}`) }))} onSelect={setUnit} /></div>
                      </div>
                    </>
                  )}
                  {row(t("requests.crop"), "crop",
                    <select {...box("crop")} value={crop} onChange={(event) => setCrop(event.target.value)}>
                      <option value="">{t("requests.choose")}</option>
                      {(["soybean", "wheat", "other"] as const).map((each) => <option key={each} value={each}>{t(`requests.crops.${each}`)}</option>)}
                    </select>)}
                </>
              )}
              {service && row(t("requests.quantity", { unit: t(`khata.unit.${service.billingUnit}`) }), "estimatedQuantity",
                <>
                  <input {...box("estimatedQuantity")} inputMode="decimal" autoComplete="off" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
                  {service.billingUnit === "acre" && !quantity.trim() && acres && <span className="mt-1 block font-normal text-muted">{t("desk.wholeField", { acres: formatAcres(acres) })}</span>}
                </>)}
            </div>
          </Section>
        </div>

        <aside aria-label={t("desk.best")} className="xl:border-l xl:border-line xl:pl-8">
          <div className="grid gap-4 xl:sticky xl:top-4">
            <h2>{t(isTool ? "desk.toolTitle" : "desk.best")}</h2>
            {isTool ? (
              <p className="text-muted">{t("desk.toolNote")}</p>
            ) : best.isError ? (
              <Notice tone="bad" role="alert">{best.error instanceof ApiError ? problemText(best.error) : t("api.SERVER_ERROR")}</Notice>
            ) : best.isFetching && !best.data ? (
              <p role="status" className="text-muted">{t("desk.looking")}</p>
            ) : !best.data ? (
              <p className="text-muted">{t("desk.fillFirst")}</p>
            ) : job ? (
              <>
                <div className="rounded-lg bg-brand-800 px-5 py-4 text-white" aria-live="polite">
                  <p className="font-serif text-2xl font-semibold"><When at={job.startsAt} /></p>
                  <p className="mt-0.5 text-sm text-brand-100">{t("desk.hours", { count: best.data.hours })}</p>
                </div>
                <ul className="grid gap-2.5">
                  <li className="flex items-center gap-2.5"><Tractor aria-hidden size={18} className="shrink-0 text-leaf" /> {job.machines.join(" + ")}</li>
                  {job.operator && <li className="flex items-center gap-2.5"><UserRound aria-hidden size={18} className="shrink-0 text-leaf" /> {job.operator}</li>}
                  <li className="flex items-center gap-2.5"><MapPin aria-hidden size={18} className="shrink-0 text-leaf" /> {t("desk.drive", { minutes: job.travelMinutes })}</li>
                </ul>
                {indiaDay(new Date(job.startsAt)) > day && <Notice tone="warn">{t("desk.laterDay")}</Notice>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={ui.quiet} disabled={best.isFetching} onClick={() => setLater({ key, at: new Date(Date.parse(job.startsAt) + 30 * 60_000).toISOString() })}><Clock aria-hidden size={16} /> {t("desk.later")}</button>
                  {after && <button type="button" className={ui.quiet} onClick={() => setLater(null)}>{t("desk.first")}</button>}
                </div>
              </>
            ) : (
              <Notice tone="warn" role="status">{best.data.why === "RAIN" ? t("desk.rain", { mm: best.data.rainMm, needed: best.data.rainNeeded }) : t("desk.noTime")}</Notice>
            )}
            {error && <Notice tone="bad" role="alert">{error}</Notice>}
            <div className="grid gap-2 border-t border-line pt-4">
              {!isTool && <button type="submit" className={`${ui.primary} min-h-12! text-base!`} disabled={busy !== "" || !job || best.isFetching}><CalendarCheck aria-hidden size={19} /> {t(busy === "approve" ? "auth.wait" : "desk.approve")}</button>}
              <button type="button" className={isTool ? `${ui.primary} min-h-12! text-base!` : ui.secondary} disabled={busy !== ""} onClick={() => void save("wait")}>{t(busy === "wait" ? "auth.wait" : isTool ? "desk.saveTool" : "desk.wait")}</button>
              <p className="text-sm text-muted">{t("desk.after")}</p>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}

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
