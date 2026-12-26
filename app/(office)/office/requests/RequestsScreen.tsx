"use client";
import { Phone, PhoneMissed, Mic, Users, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { VoiceRecorder } from "@/components/VoiceRecorder";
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
  type RequestItem,
  type RequestStatus,
  type ServiceOption,
} from "@/shared/schemas/requests";
import { understand } from "@/shared/spoken";
import { VillagePicker, villageLabel } from "../farmers/VillagePicker";
import { BookFromRequestForm } from "./BookFromRequestForm";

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
  initialItems,
  services,
  villages,
  groups,
  today,
}: {
  initialItems: RequestItem[];
  services: ServiceOption[];
  villages: VillageItem[];
  groups: GroupOption[];
  today: string;
}) {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<RequestStatus>("new");
  const [items, setItems] = useState<RequestItem[]>(initialItems);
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
  const [bookingId, setBookingId] = useState<number | null>(null);
  const [declineId, setDeclineId] = useState<number | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFields, setActionFields] = useState<Record<string, string>>({});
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

  async function loadList(nextStatus: RequestStatus) {
    const seq = ++listSeqRef.current;
    setLoading(true);
    setStatus(nextStatus);
    setCallBackId(null);
    setBookingId(null);
    setDeclineId(null);
    resetRowActionState();
    try {
      const data = await call<{ items: RequestItem[] }>(`/api/requests?status=${nextStatus}`);
      if (seq === listSeqRef.current) setItems(data.items);
    } catch (err) {
      if (seq === listSeqRef.current && err instanceof ApiError) {
        setError(formatApiError(err));
        // Not the other tab's farmers under this tab's name.
        setItems([]);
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
  function fillFrom(text: string) {
    const found = understand(text, villages);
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
      } else if (calledAt) body.calledAt = `${calledAt}:00+05:30`;
      const res = await call<{ request: RequestItem; merged: boolean }>("/api/requests", { body });
      let audioFailed = false;
      if (pendingAudio) {
        try {
          await uploadVoiceNote(res.request.id, pendingAudio);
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
      setBanner(t("requests.audioSaved"));
      await loadList(status);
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
      await loadList(status);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(formatApiError(err));
        setActionFields(err.fields);
      }
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("menu.requests")}</h1>
        <p className="text-sm text-muted">{t("requests.intro")}</p>
      </div>

      {banner && (
        <p role="status" className="sticky top-2 z-10 rounded-xl bg-brand-50 p-3 text-sm font-medium text-brand-800">
          {banner}
        </p>
      )}
      {error && (
        <p role="alert" className="sticky top-2 z-10 rounded-xl bg-danger-50 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      <form onSubmit={submitRequest} className={`${ui.card} space-y-4 p-5`} noValidate>
        <h2 className="text-lg font-semibold">{t("requests.logTitle")}</h2>
        <div className="channels grid grid-cols-2 gap-2 md:grid-cols-5">
          {LOGGABLE_CHANNELS.map((ch) => (
            <button
              key={ch}
              type="button"
              aria-pressed={channel === ch}
              onClick={() => {
                if (ch === "missed_call") {
                  setAudioFile(null);
                  if (audioInputRef.current) audioInputRef.current.value = "";
                }
                setChannel(ch);
              }}
              className={channel === ch ? ui.primary : ui.secondary}
            >
              {ch==="missed_call"?<PhoneMissed/>:ch==="group"?<Users/>:ch==="whatsapp_voice"?<Mic/>:ch==="call"?<Phone/>:<UserRound/>}
              {t(`requests.channels.${ch}`)}
            </button>
          ))}
        </div>

        <SpeakButton help={t("speak.requestHelp")} onHeard={fillFrom} />
        {heard && <p role="status" className="rounded-xl bg-gold-50 p-3 text-sm font-medium text-gold-700">{heard}</p>}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            <span className="mb-1 block">{t("auth.phone")}</span>
            <input
              type="tel"
              inputMode="numeric"
              ref={phoneRef}
              value={callerPhone}
              onChange={(e) => void handlePhoneChange(e.target.value)}
              placeholder="9876543210"
              aria-invalid={Boolean(formFields.callerPhone)}
              className={ui.input}
            />
            {formFields.callerPhone && <span className="mt-1 block text-xs text-danger">{t(formFields.callerPhone)}</span>}
          </label>

          {channel === "missed_call" && (
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("requests.calledAt")}</span>
              <input
                type="datetime-local"
                value={calledAt}
                onChange={(e) => setCalledAt(e.target.value)}
                aria-invalid={Boolean(formFields.calledAt)}
                className={ui.input}
              />
              <span className="mt-1 block text-xs text-muted">{t("requests.calledAtHelp")}</span>
            </label>
          )}

          {channel !== "missed_call" && (
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("requests.serviceOptional")}</span>
              <select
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
              <span className="mb-1 block">{t("requests.group")}</span>
              <select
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
        </div>

        {lookup && (
          <div className="rounded-xl bg-brand-50 p-3 text-sm">
            <p className="font-semibold text-brand-800">
              {t("requests.knownFarmer")}:{" "}
              <Link href={`/office/farmers/${lookup.id}`} className="underline">
                {lookup.fullName}
              </Link>{" "}
              · {villageLabel({ name: lookup.villageName, nameHi: lookup.villageNameHi }, i18n.language)}
            </p>
            {lookup.fields.length > 0 && (
              <p className="mt-1 text-muted">
                {t("requests.savedFields")}:{" "}
                {lookup.fields.map((f) => `${f.label} (${formatAcres(f.areaAcres)} ${t("farmers.units.acre")})`).join(", ")}
              </p>
            )}
          </div>
        )}

        {channel !== "missed_call" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("requests.note")}</span>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={`${ui.input} py-2`}
              />
            </label>
            <div className="grid content-start gap-2">
            <VoiceRecorder label={t("record.start")} disabled={saving} onRecorded={(file) => {
              if (audioInputRef.current) audioInputRef.current.value = "";
              setAudioFile(file);
            }} />
            {audioFile && <AudioPreview file={audioFile} />}
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("requests.voiceNote")}</span>
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*"
                onChange={(e) => setAudioFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-xl border border-line bg-surface p-2 text-sm"
              />
              <span className="mt-1 block text-xs text-muted">{t("requests.voiceNoteHint")}</span>
            </label>
            </div>
          </div>
        )}

        <button type="submit" disabled={saving} className={ui.primary}>
          {saving ? t("auth.wait") : t("requests.save")}
        </button>
      </form>

      <div className="flex flex-wrap gap-2">
        {REQUEST_STATUSES.map((st) => (
          <button
            key={st}
            type="button"
            aria-pressed={status === st}
            onClick={() => {
              setError("");
              void loadList(st);
            }}
            className={status === st ? ui.primary : ui.secondary}
          >
            {t(`requests.statuses.${st}`)}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-muted">{t("auth.wait")}</p>
      ) : items.length === 0 ? (
        <p className={`${ui.card} p-6 text-center text-muted`}>{t("requests.none")}</p>
      ) : (
        <ul className="space-y-4">
          {items.map((item) => (
            <li key={item.id} className={`${ui.card} p-4`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">
                    {item.farmerName ? (
                      <Link href={`/office/farmers/${item.farmerId}`} className="text-brand-800 hover:underline">
                        {item.farmerName}
                      </Link>
                    ) : (
                      <span>{item.callerPhone}</span>
                    )}{" "}
                    <span className="ml-2 rounded-full bg-gold-50 px-2.5 py-0.5 text-xs font-medium text-gold-700">
                      {t(item.asked ? "requests.fromLink" : `requests.channels.${item.channel}`)}
                    </span>
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {item.callerPhone}
                    {item.farmerVillageName
                      ? ` · ${villageLabel({ name: item.farmerVillageName, nameHi: item.farmerVillageNameHi }, i18n.language)}`
                      : ""}
                    {item.serviceName ? ` · ${(i18n.language === "hi" && item.serviceNameHi) || item.serviceName}` : ""}
                    {item.groupName ? ` · ${item.groupName}` : ""}
                    {" · "}
                    <When at={item.receivedAt} />
                  </p>
                  {item.asked && (
                    <p className="mt-2 text-sm font-medium">
                      {[
                        item.asked.toolKind && t(`board.tool.${item.asked.toolKind}`),
                        !item.asked.toolKind && (item.fields.find((f) => f.id === item.asked!.fieldId)?.label ?? t("requests.askField")),
                        item.asked.crop && t(`requests.crops.${item.asked.crop}`),
                      ].filter(Boolean).join(", ")}
                      {", "}
                      <CalendarDate day={item.asked.preferredDate} />
                    </p>
                  )}
                  {item.note && <p className="mt-2 whitespace-pre-line text-sm">{item.note}</p>}
                  {item.fields.length > 0 && (
                    <p className="mt-2 text-xs text-muted">
                      {t("requests.savedFields")}:{" "}
                      {item.fields.map((f) => `${f.label} (${formatAcres(f.areaAcres)} ${t("farmers.units.acre")})`).join(", ")}
                    </p>
                  )}
                </div>
                <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800">
                  {t(`requests.statuses.${item.status}`)}
                </span>
              </div>

              {item.hasVoiceNote && (
                <div className="mt-3">
                  <audio controls preload="none" src={`/api/requests/${item.id}/voice-note`} className="w-full max-w-md" />
                </div>
              )}

              {(item.status === "new" || item.status === "called_back") && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <a href={`tel:+91${item.callerPhone}`} className={ui.secondary}>
                    <Phone aria-hidden size={17} /> {t("requests.callNow")}
                  </a>
                  {item.status === "new" && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      className={ui.secondary}
                      onClick={() => {
                        if (item.farmerId) {
                          void handleCallBack(item, false);
                        } else {
                          resetRowActionState();
                          // The village the caller named, when the note has one.
                          const said = item.note ? understand(item.note, villages).villageId : undefined;
                          if (said !== undefined) setCbVillageId(said);
                          setCallBackId(callBackId === item.id ? null : item.id);
                          setDeclineId(null);
                          setBookingId(null);
                        }
                      }}
                    >
                      {t("requests.markCalledBack")}
                    </button>
                  )}

                  {item.farmerId && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      className={ui.primary}
                      onClick={() => {
                        resetRowActionState();
                        setBookingId(bookingId === item.id ? null : item.id);
                        setCallBackId(null);
                        setDeclineId(null);
                      }}
                    >
                      {t("requests.book")}
                    </button>
                  )}

                  <label className={`${ui.secondary} cursor-pointer`}>
                    {item.hasVoiceNote ? t("requests.replaceAudio") : t("requests.attachAudio")}
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        void attachAudioToExisting(item.id, file);
                      }}
                    />
                  </label>
                  <VoiceRecorder label={t("record.start")} disabled={actionBusy} onRecorded={(file) => void attachAudioToExisting(item.id, file)} />

                  <button
                    type="button"
                    disabled={actionBusy}
                    className={ui.secondary}
                    onClick={() => {
                      resetRowActionState();
                      setDeclineId(declineId === item.id ? null : item.id);
                      setCallBackId(null);
                      setBookingId(null);
                    }}
                  >
                    {t("requests.decline")}
                  </button>
                </div>
              )}

              {callBackId === item.id && !item.farmerId && (
                <div className="mt-4 space-y-3 rounded-xl border border-line bg-canvas p-4">
                  <p className="text-sm font-medium">{t("requests.newCallerPrompt")}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <input
                        type="text"
                        value={cbName}
                        aria-invalid={Boolean(actionFields.fullName)}
                        onChange={(e) => setCbName(e.target.value)}
                        placeholder={t("farmers.name")}
                        className={ui.input}
                      />
                      {actionFields.fullName && (
                        <span className="mt-1 block text-xs text-danger">{t(actionFields.fullName)}</span>
                      )}
                    </div>
                    <div>
                      <VillagePicker
                        villages={villages}
                        value={cbVillageId}
                        onChange={setCbVillageId}
                        invalid={Boolean(actionFields.villageId)}
                      />
                      {actionFields.villageId && (
                        <span className="mt-1 block text-xs text-danger">{t(actionFields.villageId)}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={actionBusy || !cbName.trim() || !cbVillageId}
                      className={ui.primary}
                      onClick={() => void handleCallBack(item, true)}
                    >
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
                </div>
              )}

              {declineId === item.id && (
                <div className="mt-4 space-y-3 rounded-xl border border-danger/30 bg-danger-50/40 p-4">
                  <div>
                    <input
                      type="text"
                      value={declineReason}
                      aria-invalid={Boolean(actionFields.note)}
                      onChange={(e) => setDeclineReason(e.target.value)}
                      placeholder={t("requests.declineReason")}
                      className={ui.input}
                    />
                    {actionFields.note && (
                      <span className="mt-1 block text-xs text-danger">{t(actionFields.note)}</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={actionBusy || declineReason.trim().length < 3}
                      className={ui.primary}
                      onClick={() => void handleDecline(item.id)}
                    >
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
                </div>
              )}

              {bookingId === item.id && (
                <BookFromRequestForm
                  request={item}
                  services={services}
                  villages={villages}
                  defaultDate={today}
                  onBooked={(id, pos) => {
                    setBookingId(null);
                    setBanner(pos ? t("requests.bookedQueued", { id, pos }) : t("requests.bookedOk", { id }));
                    void loadList(status);
                  }}
                  onCancel={() => setBookingId(null)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
