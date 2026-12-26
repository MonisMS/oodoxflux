"use client";
import { Users, CalendarPlus } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { formatAcres } from "@/shared/format";
import type { VillageItem } from "@/shared/schemas/farmers";
import type { GroupBookingResult, GroupDetailItem, GroupFarmerOption } from "@/shared/schemas/groups";
import type { ServiceOption } from "@/shared/schemas/requests";
import { VillagePicker, villageLabel } from "../farmers/VillagePicker";

interface DraftRow {
  rowKey: string;
  farmerId: number | "";
  fieldId: number | "";
  crop: "soybean" | "wheat" | "other" | "";
  toolKind: "battery_sprayer" | "water_pump";
  estimatedQuantity: string;
}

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
  today,
  initialGroupId,
  initialRequestId,
}: {
  initialGroups: GroupDetailItem[];
  villages: VillageItem[];
  farmers: GroupFarmerOption[];
  services: ServiceOption[];
  today: string;
  initialGroupId?: number;
  initialRequestId?: number;
}) {
  const { t, i18n } = useTranslation();
  const [groups, setGroups] = useState(initialGroups);
  const [selectedGroupId, setSelectedGroupId] = useState<number | "">(
    initialGroupId && initialGroups.some((g) => g.id === initialGroupId)
      ? initialGroupId
      : (initialGroups[0]?.id ?? ""),
  );
  const [linkedRequestId, setLinkedRequestId] = useState<number | undefined>(initialRequestId);

  // Create group state
  const [showNew, setShowNew] = useState(initialGroups.length === 0);
  const [groupName, setGroupName] = useState("");
  const [groupVillageId, setGroupVillageId] = useState<number | "">(villages[0]?.id ?? "");
  const [leaderFarmerId, setLeaderFarmerId] = useState<number | "">("");
  const [creating, setCreating] = useState(false);

  // Batch booking state
  const nextRowKeyRef = useRef(2);
  const [serviceId, setServiceId] = useState<number | "">(services[0]?.id ?? "");
  const [preferredDate, setPreferredDate] = useState(today);
  const [rows, setRows] = useState<DraftRow[]>(() => [emptyRow("row-1")]);
  const [bookingBusy, setBookingBusy] = useState(false);

  const [banner, setBanner] = useState("");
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
      setFieldErrors({ villageId: t("farmers.chooseVillage") });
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
      setSelectedGroupId(res.id);
      setGroupName("");
      setLeaderFarmerId("");
      setShowNew(false);
      setBanner(t("groups.created"));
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
      setRows((prev) => prev.map((row) => ({ ...row, estimatedQuantity: "" })));
      setFieldErrors({});
    } else {
      clearFieldErrors("serviceId");
    }
  }

  function handleSelectGroup(nextId: number | "") {
    setSelectedGroupId(nextId);
    clearFieldErrors("groupId");
  }

  function addRow() {
    const rowKey = `row-${nextRowKeyRef.current++}`;
    setRows((prev) => [...prev, emptyRow(rowKey)]);
    clearFieldErrors("rows");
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
        if (i !== index) return row;
        const next = { ...row, ...patch };
        if (patch.farmerId !== undefined) {
          const farmer = farmers.find((f) => f.id === patch.farmerId);
          next.fieldId = farmer?.fields[0]?.id ?? "";
        }
        return next;
      }),
    );
    const keysToClear = ["rows", ...Object.keys(patch).map((k) => `rows.${index}.${k}`)];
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
        ...(linkedRequestId !== undefined ? { requestId: linkedRequestId } : {}),
        rows: rows.map((r) => {
          const trimmedQty = r.estimatedQuantity.trim();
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
      setLinkedRequestId(undefined);
      setBanner(t("groups.booked", { count: result.count }));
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("menu.groups")}</h1>
          <p className="text-sm text-muted">{t("groups.intro")}</p>
        </div>
        <button type="button" className={ui.secondary} onClick={() => setShowNew((v) => !v)}>
          {showNew ? t("farmers.cancel") : t("groups.newGroup")}
        </button>
      </div>

      {linkedRequestId !== undefined && (
        <p role="status" className="rounded-xl border border-brand-600 bg-brand-50 p-3 text-sm font-medium text-brand-800">
          {t("groups.fromRequest", { id: linkedRequestId })}
        </p>
      )}
      {banner && (
        <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm font-medium text-brand-800">
          {banner}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      {showNew && (
        <form onSubmit={handleCreateGroup} className={`${ui.card} space-y-4 p-5`} noValidate>
          <h2 className="text-lg font-semibold">{t("groups.createTitle")}</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("groups.name")}</span>
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={t("groups.nameHint")}
                aria-invalid={Boolean(fieldErrors.name)}
                className={ui.input}
              />
              {fieldErrors.name && <span className="mt-1 block text-xs text-danger">{fieldErrors.name}</span>}
            </label>
            <div className="text-sm font-medium">
              <label htmlFor="group-village" className="mb-1 block">
                {t("farmers.village")}
              </label>
              <VillagePicker
                id="group-village"
                villages={villages}
                value={groupVillageId}
                onChange={setGroupVillageId}
                invalid={Boolean(fieldErrors.villageId)}
              />
              {fieldErrors.villageId && <span className="mt-1 block text-xs text-danger">{fieldErrors.villageId}</span>}
            </div>
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("groups.leader")}</span>
              <select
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
          <button type="submit" disabled={creating} className={ui.primary}>
            {creating ? t("auth.wait") : t("groups.saveGroup")}
          </button>
        </form>
      )}

      {groups.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {groups.map((g) => (
            <li
              key={g.id}
              className={`${ui.card} p-4 ${selectedGroupId === g.id ? "border-brand-600 bg-brand-50/40" : ""}`}
            >
              <button
                type="button"
                className="w-full text-left"
                onClick={() => handleSelectGroup(g.id)}
              >
                <p className="flex items-center gap-2 font-semibold"><Users size={19}/>{g.name}</p>
                <p className="text-sm text-muted">
                  {villageLabel({ name: g.villageName, nameHi: g.villageNameHi }, i18n.language)}
                  {g.leaderName ? ` · ${g.leaderName} (${g.leaderPhone})` : ""}
                </p>
                <p className="mt-1 text-xs font-medium text-brand-800">
                  {t("groups.summary", { members: g.memberCount, rates: g.rateCount })}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleBookGroup} className={`${ui.card} space-y-4 p-5`} noValidate>
        <h2 className="flex items-center gap-2 text-lg font-semibold"><CalendarPlus/>{t("groups.bookTitle")}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-sm font-medium">
            <span className="mb-1 block">{t("groups.selectGroup")}</span>
            <select
              value={selectedGroupId === "" ? "" : String(selectedGroupId)}
              onChange={(e) => handleSelectGroup(e.target.value ? Number(e.target.value) : "")}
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
            <span className="mb-1 block">{t("requests.service")}</span>
            <select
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
            {fieldErrors.serviceId && <span className="mt-1 block text-xs text-danger">{fieldErrors.serviceId}</span>}
          </label>
          <label className="block text-sm font-medium">
            <span className="mb-1 block">{t("requests.preferredDate")}</span>
            <input
              type="date"
              value={preferredDate}
              onChange={(e) => {
                setPreferredDate(e.target.value);
                clearFieldErrors("preferredDate");
              }}
              aria-invalid={Boolean(fieldErrors.preferredDate)}
              className={ui.input}
            />
            {fieldErrors.preferredDate && <span className="mt-1 block text-xs text-danger">{fieldErrors.preferredDate}</span>}
          </label>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{t("groups.families")}</h3>
            <button
              type="button"
              className={ui.secondary}
              onClick={addRow}
            >
              + {t("groups.addFamily")}
            </button>
          </div>
          {fieldErrors.rows && (
            <p role="alert" className="text-xs font-medium text-danger">
              {fieldErrors.rows}
            </p>
          )}

          {rows.map((row, index) => {
            const farmer = farmers.find((f) => f.id === row.farmerId);
            const rowErr = Object.entries(fieldErrors)
              .filter(([k]) => k.startsWith(`rows.${index}.`))
              .map(([, msg]) => msg);
            return (
              <div
                key={row.rowKey}
                className={`space-y-3 rounded-xl border p-3 ${rowErr.length > 0 ? "border-danger bg-danger-50/40" : "border-line bg-canvas/50"}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{t("groups.rowLabel", { num: index + 1 })}</span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      className="text-xs font-medium text-danger hover:underline"
                      onClick={() => removeRow(index)}
                    >
                      {t("groups.remove")}
                    </button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="block text-sm font-medium">
                    <span className="mb-1 block">{t("groups.farmer")}</span>
                    <select
                      value={row.farmerId === "" ? "" : String(row.farmerId)}
                      onChange={(e) => updateRow(index, { farmerId: e.target.value ? Number(e.target.value) : "" })}
                      className={ui.input}
                    >
                      <option value="">{t("groups.choose")}</option>
                      {farmers.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.fullName} ({f.villageName})
                        </option>
                      ))}
                    </select>
                  </label>

                  {isTool ? (
                    <label className="block text-sm font-medium">
                      <span className="mb-1 block">{t("requests.toolKind")}</span>
                      <select
                        value={row.toolKind}
                        onChange={(e) => updateRow(index, { toolKind: e.target.value as "battery_sprayer" | "water_pump" })}
                        className={ui.input}
                      >
                        <option value="battery_sprayer">{t("requests.tools.battery_sprayer")}</option>
                        <option value="water_pump">{t("requests.tools.water_pump")}</option>
                      </select>
                    </label>
                  ) : (
                    <>
                      <label className="block text-sm font-medium">
                        <span className="mb-1 block">{t("requests.field")}</span>
                        <select
                          value={row.fieldId === "" ? "" : String(row.fieldId)}
                          onChange={(e) => updateRow(index, { fieldId: e.target.value ? Number(e.target.value) : "" })}
                          className={ui.input}
                          disabled={!farmer || farmer.fields.length === 0}
                        >
                          <option value="">
                            {farmer && farmer.fields.length === 0 ? t("requests.noFields") : t("groups.choose")}
                          </option>
                          {farmer?.fields.map((fl) => (
                            <option key={fl.id} value={fl.id}>
                              {fl.label} ({formatAcres(fl.areaAcres)} ac)
                            </option>
                          ))}
                        </select>
                        {farmer && farmer.fields.length === 0 && (
                          <Link href={`/office/farmers/${farmer.id}`} className="mt-1 inline-block text-xs text-brand-700 underline">
                            {t("farmers.addField")}
                          </Link>
                        )}
                      </label>

                      <label className="block text-sm font-medium">
                        <span className="mb-1 block">{t("requests.crop")}</span>
                        <select
                          value={row.crop}
                          onChange={(e) => updateRow(index, { crop: e.target.value as DraftRow["crop"] })}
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

                  <label className="block text-sm font-medium">
                    <span className="mb-1 block">{t("requests.quantity", { unit: selectedService?.billingUnit ?? "hour" })}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={row.estimatedQuantity}
                      onChange={(e) => updateRow(index, { estimatedQuantity: e.target.value })}
                      placeholder={selectedService?.billingUnit === "acre" ? t("requests.autoFieldSize") : "2"}
                      className={ui.input}
                    />
                  </label>
                </div>
                {rowErr.length > 0 && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {rowErr.join(" · ")}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <p className="text-xs text-muted">{t("groups.allOrNothing")}</p>
        <button type="submit" disabled={bookingBusy || groups.length === 0} className={ui.primary}>
          {bookingBusy ? t("auth.wait") : t("groups.bookAll", { count: rows.length })}
        </button>
      </form>
    </div>
  );
}
