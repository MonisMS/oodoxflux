"use client";
import { CalendarPlus, Phone, PhoneMissed } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { VoiceRecorder } from "@/components/VoiceRecorder";
import { Badge, Empty, Notice, PageHeader, Pager, Segments, Sheet, Tabs } from "@/components/kit";
import { SpeakButton } from "@/components/SpeakButton";
import { CalendarDate } from "@/components/CalendarDate";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { formatAcres } from "@/shared/format";
import { mobileDigits, PHONE_PATTERN, type FarmerLookupResult, type GroupOption, type VillageItem } from "@/shared/schemas/farmers";
import {
  LOGGABLE_CHANNELS,
  MAX_VOICE_NOTE_BYTES,
  REQUEST_STATUSES,
  REQUESTS_PER_PAGE,
  type RequestItem,
  type RequestPage,
  type RequestStatus,
  type ServiceOption,
} from "@/shared/schemas/requests";
import type { Listened } from "@/shared/schemas/desk";
import { understand } from "@/shared/spoken";
import { VillagePicker, villageLabel } from "../farmers/VillagePicker";

/** Lets staff hear the sound before they save it. */
function AudioPreview({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address must be made and freed together
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return <audio controls src={url} className="w-full" />;
}

export function RequestsScreen({
  first,
  initialStatus,
  services,
  villages,
  groups,
  listens,
}: {
  first: RequestPage;
  initialStatus: RequestStatus;
  services: ServiceOption[];
  villages: VillageItem[];
  groups: GroupOption[];
  /** The server can write down a recording. */
  listens: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<RequestStatus>(initialStatus);
  const [items, setItems] = useState<RequestItem[]>(first.items);
  const [total, setTotal] = useState(first.total);
  const [page, setPage] = useState(first.page);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState("");
  const [error, setError] = useState("");

  // Log contact form
  const [channel, setChannel] = useState<(typeof LOGGABLE_CHANNELS)[number]>("missed_call");
  const [callerPhone, setCallerPhone] = useState("");
  // Empty means now. A farmer who called earlier keeps that place in the queue.
  const [calledAt, setCalledAt] = useState("");
  const phoneRef = useRef<HTMLInputElement>(null);
  const [rentalServiceId, setRentalServiceId] = useState<number | "">("");
  const [farmerGroupId, setFarmerGroupId] = useState<number | "">("");
  const [note, setNote] = useState("");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [lookup, setLookup] = useState<FarmerLookupResult["farmer"]>(null);
  const [heard, setHeard] = useState("");
  const [saving, setSaving] = useState(false);
  const [formFields, setFormFields] = useState<Record<string, string>>({});

  // Per-row action state
  const [callBackId, setCallBackId] = useState<number | null>(null);
  const [cbName, setCbName] = useState("");
  const [cbVillageId, setCbVillageId] = useState<number | "">("");
  const [logging, setLogging] = useState(false);
  const [declineId, setDeclineId] = useState<number | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFields, setActionFields] = useState<Record<string, string>>({});
  const [audioVersions, setAudioVersions] = useState<Record<number, number>>({});
  const audioInputRef = useRef<HTMLInputElement>(null);
  const lookupSeqRef = useRef(0);
  const listSeqRef = useRef(0);

  function formatApiError(err: ApiError): string {
    return err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message);
  }

  function resetRowActionState() {
    setCbName("");
    setCbVillageId("");
    setDeclineReason("");
    setActionFields({});
  }

  async function loadList(nextStatus: RequestStatus, nextPage = 1) {
    window.history.replaceState(null, "", nextStatus === "new" ? "/office/requests" : `/office/requests?show=${nextStatus}`);
    const seq = ++listSeqRef.current;
    setLoading(true);
    if (nextStatus !== status) setItems([]);
    setStatus(nextStatus);
    setCallBackId(null);
    setDeclineId(null);
    resetRowActionState();
    try {
      const data = await call<RequestPage>(`/api/requests?status=${nextStatus}&page=${nextPage}&pageSize=${REQUESTS_PER_PAGE}`);
      if (seq !== listSeqRef.current) return;
      setItems(data.items);
      setTotal(data.total);
      setPage(data.page);
    } catch (err) {
      if (seq === listSeqRef.current && err instanceof ApiError) {
        setError(formatApiError(err));
      }
    } finally {
      if (seq === listSeqRef.current) setLoading(false);
    }
  }

  async function handlePhoneChange(value: string) {
    const seq = ++lookupSeqRef.current;
    const cleaned = mobileDigits(value);
    setCallerPhone(cleaned);
    if (PHONE_PATTERN.test(cleaned)) {
      try {
        const res = await call<FarmerLookupResult>(`/api/farmers/lookup?phone=${cleaned}`);
        if (seq === lookupSeqRef.current) setLookup(res.farmer);
      } catch {
        if (seq === lookupSeqRef.current) setLookup(null);
      }
    } else {
      setLookup(null);
    }
  }

  /** Fills the form from what was said. The words themselves stay in the note, so nothing is lost. */
  function fillFrom(found: Listened) {
    const text = found.heard;
    const service = services.find((one) => one.code === found.serviceCode);
    const village = villages.find((one) => one.id === found.villageId);
    if (channel === "missed_call") setChannel("call");
    if (found.phone) void handlePhoneChange(found.phone);
    if (service) setRentalServiceId(service.id);
    setNote((old) => (old.trim() ? `${old.trim()}\n${text}` : text));
    const filled = [found.phone, service && ((i18n.language === "hi" && service.nameHi) || service.name), village && villageLabel(village, i18n.language)].filter(Boolean);
    setHeard(filled.length > 0 ? t("speak.filled", { list: filled.join(", ") }) : t("speak.noteOnly"));
  }

  async function uploadVoiceNote(reqId: number, file: File) {
    const fd = new FormData();
    fd.append("audio", file);
    let response: Response;
    try {
      response = await fetch(`/api/requests/${reqId}/voice-note`, { method: "POST", body: fd });
    } catch {
      throw new ApiError(0, "NO_CONNECTION", "No connection.");
    }
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new ApiError(
        response.status,
        data?.error?.code ?? "UPLOAD_FAILED",
        data?.error?.message ?? "Upload failed.",
        data?.error?.fields,
      );
    }
  }

  async function submitRequest(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBanner("");
    setFormFields({});
    const pendingAudio = channel !== "missed_call" ? audioFile : null;
    if (pendingAudio && pendingAudio.size > MAX_VOICE_NOTE_BYTES) {
      setError(t("requests.audioTooLarge"));
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> = { channel, callerPhone };
      if (channel !== "missed_call") {
        if (rentalServiceId) body.rentalServiceId = rentalServiceId;
        if (channel === "group" && farmerGroupId) body.farmerGroupId = farmerGroupId;
        if (note.trim()) body.note = note.trim();
      } else if (calledAt) {
        body.calledAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(calledAt) ? `${calledAt}:00+05:30` : `${calledAt}+05:30`;
      }
      const res = await call<{ request: RequestItem; merged: boolean }>("/api/requests", { body });
      let audioFailed = false;
      if (pendingAudio) {
        try {
          await uploadVoiceNote(res.request.id, pendingAudio);
          setAudioVersions((prev) => ({ ...prev, [res.request.id]: (prev[res.request.id] ?? 0) + 1 }));
        } catch {
          audioFailed = true;
        }
      }
      lookupSeqRef.current += 1;
      setCallerPhone("");
      setCalledAt("");
      setHeard("");
      setNote("");
      setRentalServiceId("");
      setFarmerGroupId("");
      setAudioFile(null);
      if (audioInputRef.current) audioInputRef.current.value = "";
      setLookup(null);
      setBanner(res.merged ? t("requests.merged") : t("requests.logged"));
      if (audioFailed) setError(t("requests.audioFailedAfterSave"));
      // Ready for the next number in the call log.
      if (channel === "missed_call") phoneRef.current?.focus();
      await loadList("new");
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(formatApiError(err));
      setFormFields(err.fields);
    } finally {
      setSaving(false);
    }
  }

  async function attachAudioToExisting(reqId: number, file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > MAX_VOICE_NOTE_BYTES) return setError(t("requests.audioTooLarge"));
    setActionBusy(true);
    try {
      await uploadVoiceNote(reqId, file);
      setAudioVersions((prev) => ({ ...prev, [reqId]: (prev[reqId] ?? 0) + 1 }));
      setBanner(t("requests.audioSaved"));
      await loadList(status, page);
    } catch (err) {
      if (err instanceof ApiError) setError(formatApiError(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCallBack(item: RequestItem, createNewFarmer: boolean) {
    setError("");
    setActionFields({});
    setActionBusy(true);
    try {
      const body = createNewFarmer ? { fullName: cbName, villageId: cbVillageId || undefined } : {};
      await call(`/api/requests/${item.id}/call-back`, { body });
      setCallBackId(null);
      resetRowActionState();
      setBanner(t("requests.calledBackDone"));
      await loadList("called_back");
    } catch (err) {
      if (err instanceof ApiError) {
        setError(formatApiError(err));
        setActionFields(err.fields);
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDecline(itemId: number) {
    setError("");
    setActionFields({});
    setActionBusy(true);
    try {
      await call(`/api/requests/${itemId}/decline`, { body: { note: declineReason } });
      setDeclineId(null);
      resetRowActionState();
      await loadList(status, page);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(formatApiError(err));
        setActionFields(err.fields);
      }
    } finally {
      setActionBusy(false);
    }
  }

  const nameOf = (item: RequestItem) => item.farmerName ?? item.callerPhone;
  const calling = items.find((item) => item.id === callBackId && !item.farmerId);
  const declining = items.find((item) => item.id === declineId);
  const problem = error && <Notice tone="bad" role="alert">{error}</Notice>;

  return (
    <div className="grid gap-8">
      <PageHeader title={t("menu.requests")} note={t("requests.intro")} actions={<>
        <Link href="/office/new-booking" className={ui.primary}><CalendarPlus aria-hidden size={18} /> {t("menu.newBooking")}</Link>
        <button type="button" className={ui.secondary} onClick={() => { setBanner(""); setError(""); setLogging(true); }}><PhoneMissed aria-hidden size={17} /> {t("requests.logTitle")}</button>
      </>} />
      {!logging && banner && <Notice tone="good" role="status">{banner}</Notice>}
      {!logging && !calling && !declining && problem}

        <section data-paged className="scroll-mt-20" aria-busy={loading}>
          <Tabs
            label={t("khata.status")}
            value={status}
            items={REQUEST_STATUSES.map((st) => ({ value: st, label: t(`requests.statuses.${st}`) }))}
            onSelect={(st) => {
              setError("");
              void loadList(st);
            }}
          />
          {loading && items.length === 0 ? (
            <p role="status" className="py-4 text-muted">{t("auth.wait")}</p>
          ) : items.length === 0 ? (
            <Empty>{t("requests.none")}</Empty>
          ) : (
            <ul className="divide-y divide-line border-b border-line">
              {items.map((item) => (
                <li key={item.id} className="grid gap-3 py-4">
                  <div>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {item.farmerName ? (
                        <Link href={`/office/farmers/${item.farmerId}`} className="font-semibold hover:underline">
                          {item.farmerName}
                        </Link>
                      ) : (
                        <span className="font-semibold">{item.callerPhone}</span>
                      )}
                      {item.asked ? <Badge tone="info">{t("requests.fromLink")}</Badge> : <Badge>{t(`requests.channels.${item.channel}`)}</Badge>}
                    </p>
                    <p className="mt-0.5 text-sm text-muted">
                      {[
                        item.farmerName && item.callerPhone,
                        item.farmerVillageName && villageLabel({ name: item.farmerVillageName, nameHi: item.farmerVillageNameHi }, i18n.language),
                        item.groupName,
                      ].filter(Boolean).map((part) => `${part} · `)}
                      <span className="whitespace-nowrap"><When at={item.receivedAt} /></span>
                    </p>
                    {item.serviceName && <p className="mt-1.5 font-medium">{(i18n.language === "hi" && item.serviceNameHi) || item.serviceName}{item.asked?.machines && <> · {t("ask.part", { machine: item.asked.machine, machines: item.asked.machines })}</>}</p>}
                    {item.asked && (
                      <p>
                        {[
                          item.asked.toolKind && t(`board.tool.${item.asked.toolKind}`),
                          !item.asked.toolKind && (item.fields.find((f) => f.id === item.asked!.fieldId)?.label ?? t("requests.askField")),
                          item.asked.crop && t(`requests.crops.${item.asked.crop}`),
                        ].filter(Boolean).join(", ")}
                        {", "}
                        <CalendarDate day={item.asked.preferredDate} />
                      </p>
                    )}
                    {item.note && <p className={`whitespace-pre-line ${item.serviceName ? "" : "mt-1.5"}`}>{item.note}</p>}
                    {item.fields.length > 0 && (
                      <p className="mt-1 text-sm text-muted">
                        {t("requests.savedFields")}:{" "}
                        {item.fields.map((f) => `${f.label} (${formatAcres(f.areaAcres)} ${t("farmers.units.acre")})`).join(", ")}
                      </p>
                    )}
                    {item.hasVoiceNote && (
                      <audio key={audioVersions[item.id] ?? 0} controls preload="none" src={`/api/requests/${item.id}/voice-note?v=${audioVersions[item.id] ?? 0}`} className="mt-2.5 h-10 w-full max-w-sm" />
                    )}
                  </div>

                  {(item.status === "new" || item.status === "called_back") && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a href={`tel:+91${item.callerPhone}`} className={ui.ghost}>
                        <Phone aria-hidden size={15} /> {t("requests.callNow")}
                      </a>
                      {item.status === "new" && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          className={ui.ghost}
                          onClick={() => {
                            if (item.farmerId) {
                              void handleCallBack(item, false);
                            } else {
                              setError("");
                              resetRowActionState();
                              // The village the caller named, when the note has one.
                              const said = item.note ? understand(item.note, villages).villageId : undefined;
                              if (said !== undefined) setCbVillageId(said);
                              setCallBackId(item.id);
                            }
                          }}
                        >
                          {t("requests.markCalledBack")}
                        </button>
                      )}

                      <Link href={item.channel === "group" ? `/office/groups?book=${item.farmerGroupId ?? ""}&request=${item.id}` : `/office/new-booking?request=${item.id}`} className={`${ui.primary} -order-1`}>
                        {t(item.channel === "group" ? "requests.bookGroup" : "requests.book")}
                      </Link>

                      <label className={`${ui.quiet} relative cursor-pointer focus-within:outline-2 focus-within:outline-brand-600`}>
                        {item.hasVoiceNote ? t("requests.replaceAudio") : t("requests.attachAudio")}
                        <input name="choice"
                          type="file"
                          accept="audio/*"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            void attachAudioToExisting(item.id, file);
                          }}
                        />
                      </label>
                      <VoiceRecorder label={t("record.start")} look={ui.quiet} disabled={actionBusy} onRecorded={(file) => void attachAudioToExisting(item.id, file)} />

                      <button
                        type="button"
                        disabled={actionBusy}
                        className={ui.quiet}
                        onClick={() => {
                          setError("");
                          resetRowActionState();
                          setDeclineId(item.id);
                        }}
                      >
                        {t("requests.decline")}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {items.length > 0 && <Pager page={page} size={REQUESTS_PER_PAGE} total={total} busy={loading} onPage={(next) => void loadList(status, next)} />}
        </section>

      <Sheet title={t("requests.logTitle")} note={t("requests.logNote")} open={logging} onClose={() => setLogging(false)}>
        <div className="grid gap-4">
          {banner && <Notice tone="good" role="status">{banner}</Notice>}
          {problem}
              <form onSubmit={submitRequest} className="grid max-w-xl gap-4" noValidate>
                <Segments
                  label={t("requests.channel")}
                  value={channel}
                  items={LOGGABLE_CHANNELS.map((ch) => ({ value: ch, label: t(`requests.channels.${ch}`) }))}
                  onSelect={(ch) => {
                    if (ch === "missed_call") {
                      setAudioFile(null);
                      if (audioInputRef.current) audioInputRef.current.value = "";
                    }
                    setChannel(ch);
                  }}
                />

                {/* A farmer who walks in is in front of the staff, who type. */}
                {channel !== "walk_in" && <SpeakButton help={t("speak.requestHelp")} villages={villages} listenAt={listens ? "/api/listen" : undefined} onHeard={fillFrom} />}
                {heard && <Notice tone="warn" role="status">{heard}</Notice>}

                <label className="block text-sm font-medium">
                  <span className="mb-1.5 block">{t("auth.phone")}</span>
                  <input name="phone" autoComplete="off"
                    type="tel"
                    inputMode="numeric"
                    ref={phoneRef}
                    value={callerPhone}
                    onChange={(e) => void handlePhoneChange(e.target.value)}
                    placeholder="9876543210"
                    aria-invalid={Boolean(formFields.callerPhone)}
                    className={ui.input}
                  />
                  {formFields.callerPhone && <span className="mt-1 block text-danger">{t(formFields.callerPhone)}</span>}
                </label>

                {channel === "missed_call" && (
                  <label className="block text-sm font-medium">
                    <span className="mb-1.5 block">{t("requests.calledAt")}</span>
                    <input name="calledAt"
                      type="datetime-local"
                      value={calledAt}
                      onChange={(e) => setCalledAt(e.target.value)}
                      aria-invalid={Boolean(formFields.calledAt)}
                      className={ui.input}
                    />
                    {formFields.calledAt && <span className="mt-1 block text-danger">{t(formFields.calledAt)}</span>}
                    <span className="mt-1.5 block font-normal text-muted">{t("requests.calledAtHelp")}</span>
                  </label>
                )}

                {lookup && (
                  <Notice tone="good">
                    <div>
                      <p>
                        {t("requests.knownFarmer")}:{" "}
                        <Link href={`/office/farmers/${lookup.id}`} className="font-semibold underline">
                          {lookup.fullName}
                        </Link>
                        , {villageLabel({ name: lookup.villageName, nameHi: lookup.villageNameHi }, i18n.language)}
                      </p>
                      {lookup.fields.length > 0 && (
                        <p className="mt-1">
                          {t("requests.savedFields")}:{" "}
                          {lookup.fields.map((f) => `${f.label} (${formatAcres(f.areaAcres)} ${t("farmers.units.acre")})`).join(", ")}
                        </p>
                      )}
                    </div>
                  </Notice>
                )}

                {channel !== "missed_call" && (
                  <label className="block text-sm font-medium">
                    <span className="mb-1.5 block">{t("requests.serviceOptional")}</span>
                    <select name="rentalServiceId"
                      value={rentalServiceId === "" ? "" : String(rentalServiceId)}
                      onChange={(e) => setRentalServiceId(e.target.value ? Number(e.target.value) : "")}
                      className={ui.input}
                    >
                      <option value="">{t("requests.notSure")}</option>
                      {services.map((svc) => (
                        <option key={svc.id} value={svc.id}>
                          {(i18n.language === "hi" && svc.nameHi) || svc.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {channel === "group" && (
                  <label className="block text-sm font-medium">
                    <span className="mb-1.5 block">{t("requests.group")}</span>
                    <select name="farmerGroupId"
                      value={farmerGroupId === "" ? "" : String(farmerGroupId)}
                      onChange={(e) => setFarmerGroupId(e.target.value ? Number(e.target.value) : "")}
                      className={ui.input}
                    >
                      <option value="">{t("farmers.noGroup")}</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {channel !== "missed_call" && (
                  <>
                    <label className="block text-sm font-medium">
                      <span className="mb-1.5 block">{t("requests.note")}</span>
                      <textarea name="note" autoComplete="off" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={ui.input} />
                    </label>
                    <div className="grid justify-items-start gap-2">
                      <VoiceRecorder label={t("record.start")} disabled={saving} onRecorded={(file) => {
                        if (audioInputRef.current) audioInputRef.current.value = "";
                        setAudioFile(file);
                      }} />
                      {audioFile && <AudioPreview file={audioFile} />}
                    </div>
                    <label className="block text-sm font-medium">
                      <span className="mb-1.5 block">{t("requests.voiceNote")}</span>
                      <input name="audioFile"
                        ref={audioInputRef}
                        type="file"
                        accept="audio/*"
                        onChange={(e) => setAudioFile(e.target.files?.[0] ?? null)}
                        className="block w-full cursor-pointer text-sm font-normal text-muted file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-line-strong file:bg-surface file:px-4 file:font-semibold file:text-ink hover:file:bg-canvas pointer-coarse:file:min-h-11"
                      />
                      <span className="mt-1.5 block font-normal text-muted">{t("requests.voiceNoteHint")}</span>
                    </label>
                  </>
                )}

                <button type="submit" disabled={saving} className={`${ui.primary} justify-self-start`}>
                  {saving ? t("auth.wait") : t("requests.save")}
                </button>
              </form>
        </div>
      </Sheet>

      <Sheet
        title={t("requests.markCalledBack")}
        note={calling && nameOf(calling)}
        open={Boolean(calling)}
        onClose={() => {
          setCallBackId(null);
          resetRowActionState();
        }}
      >
        {calling && (
          <form
            className="grid gap-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void handleCallBack(calling, true);
            }}
          >
            {problem}
            <p>{t("requests.newCallerPrompt")}</p>
            <div className="grid gap-4">
              <label className="block text-sm font-medium">
                <span className="mb-1.5 block">{t("farmers.name")}</span>
                <input name="cbName" autoComplete="off"
                  type="text"
                  value={cbName}
                  aria-invalid={Boolean(actionFields.fullName)}
                  onChange={(e) => setCbName(e.target.value)}
                  className={ui.input}
                />
                {actionFields.fullName && <span className="mt-1 block text-danger">{t(actionFields.fullName)}</span>}
              </label>
              <div className="text-sm font-medium">
                <label htmlFor="caller-village" className="mb-1.5 block">{t("farmers.village")}</label>
                <VillagePicker
                  id="caller-village"
                  villages={villages}
                  value={cbVillageId}
                  onChange={setCbVillageId}
                  invalid={Boolean(actionFields.villageId)}
                />
                {actionFields.villageId && <span className="mt-1 block text-danger">{t(actionFields.villageId)}</span>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-line pt-5">
              <button type="submit" disabled={actionBusy || !cbName.trim() || !cbVillageId} className={ui.primary}>
                {t("requests.saveAndCallBack")}
              </button>
              <button
                type="button"
                className={ui.secondary}
                onClick={() => {
                  setCallBackId(null);
                  resetRowActionState();
                }}
              >
                {t("farmers.cancel")}
              </button>
            </div>
          </form>
        )}
      </Sheet>

      <Sheet
        title={t("requests.declineTitle")}
        note={declining && nameOf(declining)}
        open={Boolean(declining)}
        onClose={() => {
          setDeclineId(null);
          resetRowActionState();
        }}
      >
        {declining && (
          <form
            className="grid gap-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void handleDecline(declining.id);
            }}
          >
            {problem}
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("requests.declineReason")}</span>
              <input name="declineReason" autoComplete="off"
                type="text"
                value={declineReason}
                aria-invalid={Boolean(actionFields.note)}
                onChange={(e) => setDeclineReason(e.target.value)}
                className={ui.input}
              />
              {actionFields.note && <span className="mt-1 block text-danger">{t(actionFields.note)}</span>}
            </label>
            <div className="flex flex-wrap gap-2 border-t border-line pt-5">
              <button type="submit" disabled={actionBusy || declineReason.trim().length < 3} className={ui.danger}>
                {t("requests.confirmDecline")}
              </button>
              <button
                type="button"
                className={ui.secondary}
                onClick={() => {
                  setDeclineId(null);
                  resetRowActionState();
                }}
              >
                {t("farmers.cancel")}
              </button>
            </div>
          </form>
        )}
      </Sheet>
    </div>
  );
}
