"use client";
import { Plus, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Notice, PageHeader, Section, Sheet, Paged } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { dateText, timeText } from "@/shared/dates";
import { formatAcres } from "@/shared/format";
import type { VillageItem } from "@/shared/schemas/farmers";
import type { GroupBookingResult, GroupDetailItem, GroupFarmerOption } from "@/shared/schemas/groups";
import type { RequestItem, ServiceOption } from "@/shared/schemas/requests";
import { VillagePicker, villageLabel } from "../farmers/VillagePicker";

interface DraftRow {
  rowKey: string;
  farmerId: number | "";
  fieldId: number | "";
  crop: "soybean" | "wheat" | "other" | "";
  toolKind: "battery_sprayer" | "water_pump";
  estimatedQuantity: string;
  /** Someone typed the amount. Until then it follows the size of the field. */
  typed?: boolean;
  /** Not a member of the group: the whole farmer list is offered. */
  outsider?: boolean;
}
/** The server takes no more families at once. */
const MOST = 40;

const emptyRow = (rowKey: string): DraftRow => ({
  rowKey,
  farmerId: "",
  fieldId: "",
  crop: "",
  toolKind: "battery_sprayer",
  estimatedQuantity: "",
});

export function GroupsScreen({
  initialGroups,
  villages,
  farmers,
  services,
  requests,
  today,
}: {
  initialGroups: GroupDetailItem[];
  villages: VillageItem[];
  farmers: GroupFarmerOption[];
  services: ServiceOption[];
  /** Open requests from a sarpanch. */
  requests: RequestItem[];
  today: string;
}) {
  const { t, i18n } = useTranslation();
  const [groups, setGroups] = useState(initialGroups);
  // The group being booked is in the address, so the phone's Back button returns to the list.
  const router = useRouter();
  const params = useSearchParams();
  const bookParam = params.get("book");
  const selectedGroupId = groups.find((g) => String(g.id) === bookParam)?.id ?? "";
  const members = selectedGroupId === "" ? [] : farmers.filter((f) => f.farmerGroupId === selectedGroupId);
  const [listOf, setListOf] = useState<GroupDetailItem | null>(null);
  const asked = requests.filter((r) => r.farmerGroupId === null || r.farmerGroupId === selectedGroupId);
  const request = asked.find((r) => String(r.id) === params.get("request"));

  // Create group state
  const [showNew, setShowNew] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupVillageId, setGroupVillageId] = useState<number | "">("");
  const [leaderFarmerId, setLeaderFarmerId] = useState<number | "">("");
  const [creating, setCreating] = useState(false);

  // Batch booking state
  const nextRowKeyRef = useRef(2);
  const [serviceId, setServiceId] = useState<number | "">(request?.rentalServiceId ?? services[0]?.id ?? "");
  const [preferredDate, setPreferredDate] = useState(today);
  const [rows, setRows] = useState<DraftRow[]>(() => [emptyRow("row-1")]);
  const [bookingBusy, setBookingBusy] = useState(false);

  const [banner, setBanner] = useState("");
  const [booked, setBooked] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const selectedService = services.find((s) => s.id === serviceId);
  const isTool = selectedService?.isTakeHome ?? false;

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBanner("");
    setFieldErrors({});
    if (!groupVillageId) {
      setFieldErrors({ villageId: "farmers.chooseVillage" });
      return;
    }
    setCreating(true);
    try {
      const res = await call<{ id: number; items: GroupDetailItem[] }>("/api/groups", {
        body: {
          name: groupName,
          villageId: groupVillageId,
          leaderFarmerId: leaderFarmerId || null,
        },
      });
      setGroups(res.items);
      setGroupName("");
      setLeaderFarmerId("");
      setShowNew(false);
      setBanner(t("groups.created"));
      setBooked(false);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      setFieldErrors(err.fields);
    } finally {
      setCreating(false);
    }
  }

  function clearFieldErrors(...keys: string[]) {
    setFieldErrors((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (keys.includes(k)) {
          changed = true;
          continue;
        }
        next[k] = v;
      }
      return changed ? next : prev;
    });
  }

  function handleServiceChange(nextId: number | "") {
    const nextService = services.find((s) => s.id === nextId);
    const serviceShapeChanged =
      nextService?.isTakeHome !== selectedService?.isTakeHome ||
      nextService?.billingUnit !== selectedService?.billingUnit;
    setServiceId(nextId);
    if (serviceShapeChanged) {
      setRows((prev) => prev.map((row) => ({ ...row, estimatedQuantity: "", typed: false })));
      setFieldErrors({});
    } else {
      clearFieldErrors("serviceId");
    }
  }

  function handleSelectGroup(nextId: number | "") {
    window.history.replaceState(null, "", `?book=${nextId}`);
    clearFieldErrors("groupId");
  }

  function addRow() {
    const rowKey = `row-${nextRowKeyRef.current++}`;
    setRows((prev) => [...prev, emptyRow(rowKey)]);
    clearFieldErrors("rows");
  }

  /** Nobody knows the hours beforehand, but finished jobs do: half hours, as in New booking. */
  function amountOf(row: DraftRow): string {
    if (row.typed) return row.estimatedQuantity;
    const acres = Number(farmers.find((f) => f.id === row.farmerId)?.fields.find((fl) => fl.id === row.fieldId)?.areaAcres ?? 0);
    const rate = selectedService?.billingUnit === "hour" && !isTool ? selectedService.hoursPerAcre : null;
    return rate && acres > 0 ? String(Math.max(0.5, Math.ceil(acres * rate * 2 - 0.1) / 2)) : "";
  }
  // Members who can be booked and are not in the list yet. Machine work needs a saved field.
  const canAdd = members.filter((f) => (isTool || f.fields.length > 0) && !rows.some((row) => row.farmerId === f.id));
  const withoutField = isTool ? 0 : members.filter((f) => f.fields.length === 0).length;
  function addMembers() {
    const crop = rows.find((row) => row.crop)?.crop ?? "";
    setRows((prev) => {
      const kept = prev.filter((row) => row.farmerId !== "");
      const added = canAdd.slice(0, MOST - kept.length).map((f) => ({ ...emptyRow(`row-${nextRowKeyRef.current++}`), farmerId: f.id, fieldId: f.fields[0]?.id ?? ("" as const), crop }));
      return [...kept, ...added];
    });
    setFieldErrors({});
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
    setFieldErrors((prev) => {
      const next: Record<string, string> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (k === "rows") {
          changed = true;
          continue;
        }
        const match = /^rows\.(\d+)(\..+)?$/.exec(k);
        if (!match) {
          next[k] = v;
          continue;
        }
        changed = true;
        const rowIdx = Number(match[1]);
        if (rowIdx === index) continue;
        const newIdx = rowIdx > index ? rowIdx - 1 : rowIdx;
        next[`rows.${newIdx}${match[2] ?? ""}`] = v;
      }
      return changed ? next : prev;
    });
  }

  function updateRow(index: number, patch: Partial<DraftRow>) {
    setRows((prev) =>
      prev.map((row, i) => {
        // The first crop chosen is taken for every family that has none yet.
        if (i !== index) return patch.crop && !row.crop ? { ...row, crop: patch.crop } : row;
        const next = { ...row, ...patch };
        if (patch.farmerId !== undefined) {
          const farmer = farmers.find((f) => f.id === patch.farmerId);
          next.fieldId = farmer?.fields[0]?.id ?? "";
        }
        return next;
      }),
    );
    const keysToClear = ["rows", ...Object.keys(patch).map((k) => `rows.${index}.${k}`), ...(patch.crop ? rows.map((_, i) => `rows.${i}.crop`) : [])];
    if (patch.farmerId !== undefined) {
      keysToClear.push(`rows.${index}.fieldId`);
    }
    clearFieldErrors(...keysToClear);
  }

  async function handleBookGroup(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBanner("");
    setFieldErrors({});
    if (!selectedGroupId) {
      setError(t("groups.chooseGroup"));
      return;
    }
    setBookingBusy(true);
    try {
      const payload = {
        serviceId: serviceId || undefined,
        preferredDate,
        requestId: request?.id,
        rows: rows.map((r) => {
          const trimmedQty = amountOf(r).trim();
          return {
            farmerId: r.farmerId || undefined,
            ...(isTool
              ? {
                  toolKind: r.toolKind,
                  estimatedQuantity: trimmedQty ? trimmedQty : 1,
                }
              : {
                  fieldId: r.fieldId || undefined,
                  crop: r.crop || undefined,
                  ...(trimmedQty ? { estimatedQuantity: trimmedQty } : {}),
                }),
          };
        }),
      };
      const result = await call<GroupBookingResult>(`/api/groups/${selectedGroupId}/book`, { body: payload });
      setRows([emptyRow(`row-${nextRowKeyRef.current++}`)]);
      setBanner(t("groups.booked", { count: result.count }));
      setBooked(true);
      window.history.replaceState(null, "", "/office/groups");
      router.refresh();
      window.scrollTo(0, 0);
      try {
        const refreshed = await call<{ items: GroupDetailItem[] }>("/api/groups");
        setGroups(refreshed.items);
      } catch {
        // Keep the success banner visible if the best-effort refresh fails.
      }
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      setFieldErrors(err.fields);
    } finally {
      setBookingBusy(false);
    }
  }

  const problem = error && <Notice tone="bad" role="alert">{error}</Notice>;
  const acres = selectedService?.billingUnit === "acre";
  const openNew = () => {
    setError("");
    setBanner("");
    setFieldErrors({});
    setShowNew(true);
  };
  const startBooking = () => {
    setError("");
    setBanner("");
    setFieldErrors({});
  };

  if (bookParam !== null) {
    const columns = isTool ? "lg:grid-cols-[1.5rem_minmax(0,2fr)_minmax(0,1.5fr)_8rem_6rem]" : "lg:grid-cols-[1.5rem_minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)_8rem_6rem]";
    const quantityLabel = t("requests.quantity", { unit: t(`khata.unit.${selectedService?.billingUnit ?? "hour"}`) });
    return (
      <div className="grid gap-8">
        <PageHeader back={{ href: "/office/groups", label: t("menu.groups") }} title={t("groups.bookTitle")} note={t("groups.allOrNothing")} />
        <form onSubmit={handleBookGroup} className="grid gap-8" noValidate>
          <div className="grid gap-4 sm:grid-cols-3 lg:max-w-3xl">
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("groups.selectGroup")}</span>
              <select name="selectGroup"
                value={selectedGroupId === "" ? "" : String(selectedGroupId)}
                onChange={(e) => handleSelectGroup(e.target.value ? Number(e.target.value) : "")}
                aria-invalid={Boolean(fieldErrors.groupId)}
                className={ui.input}
              >
                <option value="">{t("groups.choose")}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("requests.service")}</span>
              <select name="service"
                value={serviceId === "" ? "" : String(serviceId)}
                onChange={(e) => handleServiceChange(e.target.value ? Number(e.target.value) : "")}
                aria-invalid={Boolean(fieldErrors.serviceId)}
                className={ui.input}
              >
                {services.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {(i18n.language === "hi" && svc.nameHi) || svc.name}
                  </option>
                ))}
              </select>
              {fieldErrors.serviceId && <span className="mt-1 block text-danger">{t(fieldErrors.serviceId)}</span>}
            </label>
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("requests.preferredDate")}</span>
              <input name="preferredDate"
                type="date"
                value={preferredDate}
                onChange={(e) => {
                  setPreferredDate(e.target.value);
                  clearFieldErrors("preferredDate");
                }}
                aria-invalid={Boolean(fieldErrors.preferredDate)}
                className={ui.input}
              />
              {fieldErrors.preferredDate && <span className="mt-1 block text-danger">{t(fieldErrors.preferredDate)}</span>}
            </label>
            {asked.length > 0 && (
              <label className="block text-sm font-medium sm:col-span-3">
                <span className="mb-1.5 block">{t("groups.request")}</span>
                <select name="request" className={ui.input} value={request?.id ?? ""} onChange={(e) => window.history.replaceState(null, "", `?book=${selectedGroupId}&request=${e.target.value}`)}>
                  <option value="">{t("groups.noRequest")}</option>
                  {asked.map((r) => (
                    <option key={r.id} value={r.id}>
                      {[`${dateText(new Date(r.receivedAt), i18n.language)}, ${timeText(new Date(r.receivedAt), i18n.language)}`, r.farmerName ?? r.callerPhone, r.note].filter(Boolean).join(" · ")}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block font-normal text-muted">{t(request ? "groups.requestKeeps" : "groups.requestHelp")}</span>
              </label>
            )}
          </div>

          <Section title={t("groups.families")} note={acres ? `${quantityLabel}: ${t("requests.autoFieldSize")}` : !isTool && selectedService?.hoursPerAcre ? t("groups.hoursHelp") : undefined}>
            {fieldErrors.rows && <p role="alert" className="mb-3 text-sm text-danger">{t(fieldErrors.rows)}</p>}
            {canAdd.length > 0 && rows.length < MOST && (
              <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                <button type="button" className={ui.secondary} onClick={addMembers}><UsersRound size={17} aria-hidden /> {t("groups.addMembers", { count: canAdd.length })}</button>
                {withoutField > 0 && <span className="text-sm text-muted">{t("groups.noField", { count: withoutField })}</span>}
              </div>
            )}
            {/* One line for each family on a wide screen; each field keeps its own label for screen readers. */}
            <div aria-hidden className={`hidden gap-3 border-b border-line-strong pb-2 text-[0.8125rem] font-medium text-muted lg:grid ${columns}`}>
              <span />
              <span>{t("groups.farmer")}</span>
              {isTool ? <span>{t("requests.toolKind")}</span> : <><span>{t("requests.field")}</span><span>{t("requests.crop")}</span></>}
              <span>{quantityLabel}</span>
            </div>
            <ul className="divide-y divide-line border-y border-line lg:border-t-0">
              {rows.map((row, index) => {
                const farmer = farmers.find((f) => f.id === row.farmerId);
                const rowErr = Object.entries(fieldErrors)
                  .filter(([k]) => k.startsWith(`rows.${index}.`))
                  .map(([, msg]) => t(msg));
                const wrong = (key: string) => Boolean(fieldErrors[`rows.${index}.${key}`]);
                return (
                  <li key={row.rowKey} className={`grid grid-cols-2 items-start gap-3 py-4 lg:py-3 ${columns} ${rowErr.length > 0 ? "bg-danger-50 max-lg:-mx-4 max-lg:px-4" : ""}`}>
                    <h3 className="self-center lg:mt-2 lg:self-start lg:text-sm lg:font-normal lg:text-muted">
                      <span className="lg:sr-only">{t("groups.rowLabel", { num: index + 1 })}</span>
                      <span aria-hidden className="hidden lg:inline">{index + 1}</span>
                    </h3>
                    <label className="block text-sm font-medium max-lg:order-1 max-lg:col-span-2">
                      <span className="mb-1.5 block lg:sr-only">{t("groups.farmer")}</span>
                      <select name="farmerId"
                        value={row.farmerId === "" ? "" : String(row.farmerId)}
                        onChange={(e) => e.target.value === "outsider" ? updateRow(index, { farmerId: "", outsider: true }) : updateRow(index, { farmerId: e.target.value ? Number(e.target.value) : "" })}
                        aria-invalid={wrong("farmerId")}
                        className={ui.input}
                      >
                        <option value="">{t("groups.choose")}</option>
                        {/* Members only, until someone outside the group is wanted: the whole list is long. */}
                        {(members.length === 0 || row.outsider ? farmers : members).map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.fullName} ({f.villageName})
                          </option>
                        ))}
                        {members.length > 0 && !row.outsider && <option value="outsider">{t("groups.outsider")}</option>}
                      </select>
                    </label>

                    {isTool ? (
                      <label className="block text-sm font-medium max-lg:order-1">
                        <span className="mb-1.5 block lg:sr-only">{t("requests.toolKind")}</span>
                        <select name="toolKind"
                          value={row.toolKind}
                          onChange={(e) => updateRow(index, { toolKind: e.target.value as "battery_sprayer" | "water_pump" })}
                          aria-invalid={wrong("toolKind")}
                          className={ui.input}
                        >
                          <option value="battery_sprayer">{t("requests.tools.battery_sprayer")}</option>
                          <option value="water_pump">{t("requests.tools.water_pump")}</option>
                        </select>
                      </label>
                    ) : (
                      <>
                        <div className="max-lg:order-1 max-lg:col-span-2">
                          <label className="block text-sm font-medium">
                            <span className="mb-1.5 block lg:sr-only">{t("requests.field")}</span>
                            <select name="fieldId"
                              value={row.fieldId === "" ? "" : String(row.fieldId)}
                              onChange={(e) => updateRow(index, { fieldId: e.target.value ? Number(e.target.value) : "" })}
                              aria-invalid={wrong("fieldId")}
                              className={`${ui.input} disabled:bg-canvas disabled:text-muted`}
                              disabled={!farmer || farmer.fields.length === 0}
                            >
                              <option value="">
                                {farmer && farmer.fields.length === 0 ? t("requests.noFields") : t("groups.choose")}
                              </option>
                              {farmer?.fields.map((fl) => (
                                <option key={fl.id} value={fl.id}>
                                  {fl.label} ({formatAcres(fl.areaAcres)} {t("farmers.units.acre")})
                                </option>
                              ))}
                            </select>
                          </label>
                          {farmer && farmer.fields.length === 0 && (
                            <Link href={`/office/farmers/${farmer.id}`} className="mt-1.5 inline-block text-sm font-medium text-brand-700 underline">
                              {t("farmers.addField")}
                            </Link>
                          )}
                        </div>

                        <label className="block text-sm font-medium max-lg:order-1">
                          <span className="mb-1.5 block lg:sr-only">{t("requests.crop")}</span>
                          <select name="crop"
                            value={row.crop}
                            onChange={(e) => updateRow(index, { crop: e.target.value as DraftRow["crop"] })}
                            aria-invalid={wrong("crop")}
                            className={ui.input}
                          >
                            <option value="">{t("groups.choose")}</option>
                            <option value="soybean">{t("requests.crops.soybean")}</option>
                            <option value="wheat">{t("requests.crops.wheat")}</option>
                            <option value="other">{t("requests.crops.other")}</option>
                          </select>
                        </label>
                      </>
                    )}

                    <label className="block text-sm font-medium max-lg:order-1">
                      <span className="mb-1.5 block lg:sr-only">{quantityLabel}</span>
                      <input name="estimatedQuantity" autoComplete="off"
                        type="text"
                        inputMode="decimal"
                        value={amountOf(row)}
                        onChange={(e) => updateRow(index, { estimatedQuantity: e.target.value, typed: true })}
                        placeholder={acres ? undefined : "2"}
                        aria-invalid={wrong("estimatedQuantity")}
                        className={ui.input}
                      />
                    </label>
                    {rows.length > 1 && (
                      <button type="button" className={`${ui.ghost} justify-self-end text-muted!`} onClick={() => removeRow(index)}>
                        {t("groups.remove")}
                      </button>
                    )}
                    {rowErr.length > 0 && (
                      <p role="alert" className="order-2 col-span-full text-sm font-medium text-danger lg:pl-9">
                        {rowErr.join(" · ")}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <button type="button" className={`${ui.ghost} mt-2`} onClick={addRow}>
              <Plus size={17} aria-hidden /> {t("groups.addFamily")}
            </button>
          </Section>

          <div className="grid justify-items-start gap-4">
            {problem}
            <button type="submit" disabled={bookingBusy || groups.length === 0} className={ui.primary}>
              {bookingBusy ? t("auth.wait") : t("groups.bookAll", { count: rows.length })}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t("menu.groups")}
        note={t("groups.intro")}
        actions={
          <button type="button" className={ui.primary} onClick={openNew}>
            <Plus size={17} aria-hidden /> {t("groups.newGroup")}
          </button>
        }
      />
      {banner && <Notice tone="good" role="status">{banner} {booked && <Link href="/office/board?view=queue" className="font-semibold underline underline-offset-2">{t("home.openQueue")}</Link>}</Notice>}

      {groups.length === 0 ? (
        <Empty>{t("groups.none")}</Empty>
      ) : (
        <Paged rows={groups}>{(page) => (
          <table className="data">
            <thead>
              <tr>
                <th>{t("groups.selectGroup")}</th>
                <th>{t("farmers.village")}</th>
                <th>{t("groups.leader")}</th>
                <th>{t("auth.phone")}</th>
                <th className="num">{t("groups.members")}</th>
                <th className="num">{t("groups.rates")}</th>
                <th><span className="sr-only">{t("replan.action")}</span></th>
              </tr>
            </thead>
            <tbody>
              {page.map((g) => {
                const village = villageLabel({ name: g.villageName, nameHi: g.villageNameHi }, i18n.language);
                return (
                  <tr key={g.id} className="linked">
                    <td>
                      <span className="font-medium">{g.name}</span>
                      <span className="block text-sm text-muted md:hidden">{village}{g.leaderName && ` · ${g.leaderName}, ${g.leaderPhone}`}</span>
                    </td>
                    <td className="wide-only">{village}</td>
                    <td className="wide-only">{g.leaderName}</td>
                    <td className="wide-only">{g.leaderPhone}</td>
                    <td className="num wide-only">
                      <button type="button" aria-haspopup="dialog" aria-label={`${g.name}: ${t("groups.members")} ${g.memberCount}`} className="relative z-10 min-h-9 px-1 font-medium text-brand-700 underline underline-offset-2" onClick={() => setListOf(g)}>{g.memberCount}</button>
                    </td>
                    <td className="num">
                      <span className="max-md:hidden">{g.rateCount}</span>
                      <button type="button" aria-haspopup="dialog" className="relative z-10 -my-2 min-h-11 underline underline-offset-2 md:hidden" onClick={() => setListOf(g)}>{t("groups.summary", { members: g.memberCount, rates: g.rateCount })}</button>
                    </td>
                    <td className="num end">
                      <Link href={`/office/groups?book=${g.id}`} aria-label={`${t("groups.book")}: ${g.name}`} className="whole text-sm font-semibold whitespace-nowrap text-brand-700" onClick={startBooking}>
                        {t("groups.book")}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}</Paged>
      )}

      <Sheet title={listOf?.name ?? ""} note={t("groups.members")} open={listOf !== null} onClose={() => setListOf(null)}>
        {listOf?.memberCount === 0 ? <Empty>{t("groups.noMembers")}</Empty> : (
          <ul className="divide-y divide-line border-y border-line">
            {farmers.filter((f) => f.farmerGroupId === listOf?.id).map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-4 py-2.5">
                <span><Link href={`/office/farmers/${f.id}`} className="font-medium hover:underline">{f.fullName}</Link><span className="block text-sm text-muted">{f.villageName}</span></span>
                <a href={`tel:+91${f.phone}`} className="inline-flex shrink-0 items-center font-medium text-brand-700 hover:underline pointer-coarse:min-h-11">{f.phone}</a>
              </li>
            ))}
          </ul>
        )}
      </Sheet>

      <Sheet title={t("groups.createTitle")} open={showNew} onClose={() => setShowNew(false)}>
        <form onSubmit={handleCreateGroup} className="grid gap-5" noValidate>
          {problem}
          <div className="grid gap-4">
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("groups.name")}</span>
              <input name="groupName" autoComplete="off"
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={t("groups.nameHint")}
                aria-invalid={Boolean(fieldErrors.name)}
                className={ui.input}
              />
              {fieldErrors.name && <span className="mt-1 block text-danger">{t(fieldErrors.name)}</span>}
            </label>
            <div className="text-sm font-medium">
              <label htmlFor="group-village" className="mb-1.5 block">
                {t("farmers.village")}
              </label>
              <VillagePicker
                id="group-village"
                villages={villages}
                value={groupVillageId}
                onChange={setGroupVillageId}
                invalid={Boolean(fieldErrors.villageId)}
              />
              {fieldErrors.villageId && <span className="mt-1 block text-danger">{t(fieldErrors.villageId)}</span>}
            </div>
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("groups.leader")}</span>
              <select name="leaderFarmerId"
                value={leaderFarmerId === "" ? "" : String(leaderFarmerId)}
                onChange={(e) => setLeaderFarmerId(e.target.value ? Number(e.target.value) : "")}
                className={ui.input}
              >
                <option value="">{t("groups.optional")}</option>
                {farmers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.fullName} ({f.phone})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-line pt-5">
            <button type="submit" disabled={creating} className={ui.primary}>
              {creating ? t("auth.wait") : t("groups.saveGroup")}
            </button>
            <button type="button" className={ui.secondary} onClick={() => setShowNew(false)}>
              {t("farmers.cancel")}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
