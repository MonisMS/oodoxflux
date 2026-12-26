"use client";
import { LandPlot } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { When } from "@/components/When";
import { ui } from "@/lib/ui";
import { dateText } from "@/shared/dates";
import { formatAcres, formatMoney } from "@/shared/format";
import type {
  FarmerProfile,
  FieldItem,
  GroupOption,
  LanguageCode,
  VillageItem,
} from "@/shared/schemas/farmers";
import { FieldForm } from "../FieldForm";
import { VillagePicker, villageLabel } from "../VillagePicker";

export function FarmerProfileScreen({
  initialProfile,
  villages,
  groups,
}: {
  initialProfile: FarmerProfile;
  villages: VillageItem[];
  groups: GroupOption[];
}) {
  const { t, i18n } = useTranslation();
  const [profile, setProfile] = useState(initialProfile);
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone);
  const [villageId, setVillageId] = useState<number | "">(profile.villageId);
  const [farmerGroupId, setFarmerGroupId] = useState<number | "">(profile.farmerGroupId ?? "");
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>(profile.preferredLanguage);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  function resetEditForm(source: FarmerProfile) {
    setFullName(source.fullName);
    setPhone(source.phone);
    setVillageId(source.villageId);
    setFarmerGroupId(source.farmerGroupId ?? "");
    setPreferredLanguage(source.preferredLanguage);
    setError("");
    setFields({});
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setError("");
    setFields({});
    if (!villageId) {
      setFields({ villageId: "farmers.chooseVillage" });
      return;
    }
    setBusy(true);
    try {
      const updated = await call<FarmerProfile>(`/api/farmers/${profile.id}`, {
        method: "PATCH",
        body: {
          fullName,
          phone,
          villageId,
          farmerGroupId: farmerGroupId || null,
          preferredLanguage,
        },
      });
      setProfile(updated);
      setEditing(false);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      setFields(err.fields);
    } finally {
      setBusy(false);
    }
  }

  function handleFieldCreated(field: FieldItem) {
    setProfile((prev) => ({
      ...prev,
      fields: [...prev.fields, field].sort((a, b) => a.label.localeCompare(b.label)),
    }));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/office/farmers" className="text-sm font-medium text-brand-700 hover:underline">
            ← {t("menu.farmers")}
          </Link>
          <h1 className="mt-1 text-2xl font-bold">{profile.fullName}</h1>
          <p className="text-sm text-muted">
            {profile.phone} · {villageLabel({ name: profile.villageName, nameHi: profile.villageNameHi }, i18n.language)}
            {profile.groupName ? ` · ${profile.groupName}` : ""} · {profile.preferredLanguage === "hi" ? "हिंदी" : "English"}
          </p>
        </div>
        <button
          type="button"
          className={ui.secondary}
          onClick={() => {
            resetEditForm(profile);
            setEditing((v) => !v);
          }}
        >
          {editing ? t("farmers.cancel") : t("farmers.edit")}
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      {editing && (
        <form onSubmit={saveProfile} className={`${ui.card} space-y-4 p-4`} noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("farmers.name")}</span>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                aria-invalid={Boolean(fields.fullName)}
                className={ui.input}
              />
              {fields.fullName && <span className="mt-1 block text-xs text-danger">{t(fields.fullName)}</span>}
            </label>
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("auth.phone")}</span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={10}
                aria-invalid={Boolean(fields.phone)}
                className={ui.input}
              />
              {fields.phone && <span className="mt-1 block text-xs text-danger">{t(fields.phone)}</span>}
            </label>
            <div className="text-sm font-medium">
              <label htmlFor="edit-farmer-village" className="mb-1 block">
                {t("farmers.village")}
              </label>
              <VillagePicker
                id="edit-farmer-village"
                villages={villages}
                value={villageId}
                onChange={setVillageId}
                invalid={Boolean(fields.villageId)}
              />
              {fields.villageId && <span className="mt-1 block text-xs text-danger">{t(fields.villageId)}</span>}
            </div>
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("farmers.groupOptional")}</span>
              <select
                value={farmerGroupId === "" ? "" : String(farmerGroupId)}
                onChange={(e) => setFarmerGroupId(e.target.value ? Number(e.target.value) : "")}
                aria-invalid={Boolean(fields.farmerGroupId)}
                className={ui.input}
              >
                <option value="">{t("farmers.noGroup")}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              {fields.farmerGroupId && <span className="mt-1 block text-xs text-danger">{t(fields.farmerGroupId)}</span>}
            </label>
            <fieldset className="text-sm font-medium">
              <legend className="mb-1 block">{t("farmers.language")}</legend>
              <div className="flex gap-2">
                {(["hi", "en"] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={preferredLanguage === lang}
                    onClick={() => setPreferredLanguage(lang)}
                    className={preferredLanguage === lang ? ui.primary : `${ui.secondary} min-h-12`}
                  >
                    {lang === "hi" ? "हिंदी" : "English"}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
          <button type="submit" disabled={busy} className={ui.primary}>
            {busy ? t("auth.wait") : t("farmers.save")}
          </button>
        </form>
      )}

      <section className="balance-summary grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className={`${ui.card} p-4`}>
          <p className="text-sm text-muted">{t("farmers.billed")}</p>
          <p className="mt-1 text-xl font-bold">{formatMoney(profile.khata.totalBilled)}</p>
        </div>
        <div className={`${ui.card} p-4`}>
          <p className="text-sm text-muted">{t("farmers.paid")}</p>
          <p className="mt-1 text-xl font-bold text-brand-700">{formatMoney(profile.khata.totalPaid)}</p>
        </div>
        <div className={`${ui.card} p-4`}>
          <p className="text-sm text-muted">{t("farmers.balance")}</p>
          <p className={`mt-1 text-xl font-bold ${Number(profile.khata.balanceDue) > 0 ? "text-danger" : ""}`}>
            {formatMoney(profile.khata.balanceDue)}
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-bold">{t("farmers.fieldsTitle")}</h2>
        {profile.fields.length === 0 ? (
          <p className={`${ui.card} p-4 text-sm text-muted`}>{t("farmers.noFields")}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {profile.fields.map((field) => (
              <li key={field.id} className={`${ui.card} p-4`}>
                <p className="flex items-center gap-2 font-semibold"><LandPlot size={19} className="text-brand-600"/>{field.label}</p>
                <p className="text-sm text-muted">
                  {villageLabel({ name: field.villageName, nameHi: field.villageNameHi }, i18n.language)} · {field.districtName}
                </p>
                <p className="mt-2 font-medium text-brand-800">
                  {field.enteredUnit === "bigha"
                    ? `${formatAcres(field.enteredArea)} ${t("farmers.units.bigha")} = ${formatAcres(field.areaAcres)} ${t("farmers.units.acre")}`
                    : `${formatAcres(field.areaAcres)} ${t("farmers.units.acre")}`}
                </p>
              </li>
            ))}
          </ul>
        )}
        <FieldForm
          key={profile.villageId}
          farmerId={profile.id}
          villages={villages}
          defaultVillageId={profile.villageId}
          onCreated={handleFieldCreated}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">
          {t("farmers.bookingsTitle")} ({profile.bookings.total})
        </h2>
        {profile.bookings.recent.length === 0 ? (
          <p className={`${ui.card} p-4 text-sm text-muted`}>{t("farmers.noBookings")}</p>
        ) : (
          <ul className="space-y-2">
            {profile.bookings.recent.map((b) => (
              <li key={b.id} className={`${ui.card} flex flex-wrap items-center justify-between gap-2 p-4`}>
                <div>
                  <p className="font-semibold">
                    # {b.id} · {(i18n.language === "hi" && b.serviceNameHi) || b.serviceName}
                  </p>
                  <p className="text-sm text-muted">
                    {[b.fieldLabel, dateText(new Date(`${b.preferredDate}T12:00:00+05:30`), i18n.language), `${formatAcres(b.estimatedQuantity)} ${t(`khata.unit.${b.billingUnit}`)}`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800">
                  {t(`portal.statuses.${b.status}`, b.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {profile.toolsOut.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold">{t("farmers.toolsOut")}</h2>
          <ul className="space-y-2">
            {profile.toolsOut.map((tool) => (
              <li key={tool.checkoutId} className={`${ui.card} flex items-center justify-between p-4`}>
                <span className="font-semibold">{tool.toolCode}</span>
                <span className="text-sm text-muted">{tool.dueBackAt && <When at={tool.dueBackAt} />}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
