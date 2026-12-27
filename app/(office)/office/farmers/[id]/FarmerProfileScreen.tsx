"use client";
import { CalendarPlus, Pencil, Wallet, Plus, Smartphone } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Empty, PageHeader, Section, Segments, Sheet, Stats, type Tone, Paged } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { formatAcres, formatMoney } from "@/shared/format";
import {
  mobileDigits,
  type FarmerProfile,
  type FieldItem,
  type GroupOption,
  type LanguageCode,
  type VillageItem,
} from "@/shared/schemas/farmers";
import { FieldForm } from "../FieldForm";
import { VillagePicker, villageLabel } from "../VillagePicker";
import { When } from "@/components/When";
import { Day } from "../../khata/parts";
import { boardLink } from "../../new-booking/FarmerBox";

/** Work still to come opens on the board or in the waiting list. */
const OPEN = ["queued", "scheduled", "in_progress"];
const STATUS_TONE: Record<string, Tone> = { in_progress: "warn", completed: "good", cancelled: "bad" };

export function FarmerProfileScreen({
  initialProfile,
  villages,
  groups,
  ownPage,
}: {
  initialProfile: FarmerProfile;
  villages: VillageItem[];
  groups: GroupOption[];
  /** The page this farmer opens on their own phone. */
  ownPage: string;
}) {
  const { t, i18n } = useTranslation();
  const [profile, setProfile] = useState(initialProfile);
  const [editing, setEditing] = useState(false);
  const [resizing, setResizing] = useState<FieldItem | null>(null);
  const [addingField, setAddingField] = useState(false);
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

  function handleFieldSaved(field: FieldItem) {
    setProfile((prev) => ({
      ...prev,
      fields: [...prev.fields.filter((each) => each.id !== field.id), field].sort((a, b) => a.label.localeCompare(b.label)),
    }));
    setAddingField(false);
    setResizing(null);
  }

  const village = (of: { villageName: string; villageNameHi: string | null }) => villageLabel({ name: of.villageName, nameHi: of.villageNameHi }, i18n.language);

  return (
    <div className="grid gap-8">
      <PageHeader
        back={{ href: "/office/farmers", label: t("menu.farmers") }}
        title={profile.fullName}
        note={
          <>
            <a href={`tel:${profile.phone}`} className="font-medium text-brand-700 hover:underline">{profile.phone}</a> · {village(profile)}
            {profile.groupName ? ` · ${profile.groupName}` : ""} · {profile.preferredLanguage === "hi" ? "हिंदी" : "English"}
          </>
        }
        actions={
          <>
          <Link href={`/office/new-booking?phone=${profile.phone}`} className={ui.primary}><CalendarPlus aria-hidden size={18} /> {t("menu.newBooking")}</Link>
          <Link href={`/office/khata/${profile.id}`} className={ui.secondary}><Wallet aria-hidden size={17} /> {t("menu.khata")}</Link>
          <a href={ownPage} target="_blank" rel="noreferrer" className={ui.secondary}><Smartphone aria-hidden size={17} /> {t("desk.farmerSees")}</a>
          <button
            type="button"
            className={ui.secondary}
            onClick={() => {
              resetEditForm(profile);
              setEditing(true);
            }}
          >
            {t("farmers.edit")}
          </button>
          </>
        }
      />

      <Sheet title={t("farmers.edit")} open={editing} onClose={() => setEditing(false)}>
        <form onSubmit={saveProfile} className="grid gap-5" noValidate>
          {error && (
            <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">
              {error}
            </p>
          )}
          <div className="grid gap-4">
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("farmers.name")}</span>
              <input name="fullName" autoComplete="off"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                aria-invalid={Boolean(fields.fullName)}
                className={ui.input}
              />
              {fields.fullName && <span className="mt-1 block text-danger">{t(fields.fullName)}</span>}
            </label>
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("auth.phone")}</span>
              <input name="phone" autoComplete="off"
                value={phone}
                onChange={(e) => setPhone(mobileDigits(e.target.value))}
                aria-invalid={Boolean(fields.phone)}
                className={ui.input}
              />
              {fields.phone && <span className="mt-1 block text-danger">{t(fields.phone)}</span>}
            </label>
            <div className="text-sm font-medium">
              <label htmlFor="edit-farmer-village" className="mb-1.5 block">
                {t("farmers.village")}
              </label>
              <VillagePicker
                id="edit-farmer-village"
                villages={villages}
                value={villageId}
                onChange={setVillageId}
                invalid={Boolean(fields.villageId)}
              />
              {fields.villageId && <span className="mt-1 block text-danger">{t(fields.villageId)}</span>}
            </div>
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("farmers.groupOptional")}</span>
              <select name="farmerGroupId"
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
              {fields.farmerGroupId && <span className="mt-1 block text-danger">{t(fields.farmerGroupId)}</span>}
            </label>
            <div className="text-sm font-medium">
              <span className="mb-1.5 block">{t("farmers.language")}</span>
              <Segments
                label={t("farmers.language")}
                value={preferredLanguage}
                items={[{ value: "hi", label: "हिंदी" }, { value: "en", label: "English" }]}
                onSelect={setPreferredLanguage}
              />
            </div>
          </div>
          <div className="flex gap-2 border-t border-line pt-5">
            <button type="submit" disabled={busy} className={ui.primary}>
              {busy ? t("auth.wait") : t("farmers.save")}
            </button>
            <button type="button" className={ui.secondary} onClick={() => setEditing(false)}>
              {t("farmers.cancel")}
            </button>
          </div>
        </form>
      </Sheet>

      <Sheet title={t("farmers.addField")} open={addingField} onClose={() => setAddingField(false)}>
        <FieldForm
          key={profile.villageId}
          farmerId={profile.id}
          villages={villages}
          defaultVillageId={profile.villageId}
          onSaved={handleFieldSaved}
        />
      </Sheet>
      <Sheet title={t("farmers.fixSize")} note={resizing?.label} open={resizing !== null} onClose={() => setResizing(null)}>
        {resizing && <FieldForm key={resizing.id} farmerId={profile.id} villages={villages} defaultVillageId={resizing.villageId} field={resizing} onSaved={handleFieldSaved} />}
      </Sheet>

      <Stats
        items={[
          { label: t("farmers.billed"), value: formatMoney(profile.khata.totalBilled) },
          { label: t("farmers.paid"), value: formatMoney(profile.khata.totalPaid) },
          Number(profile.khata.balanceDue) < 0
            ? { label: t("khata.advanceLabel"), value: formatMoney(String(-Number(profile.khata.balanceDue))), tone: "good" }
            : { label: t("farmers.balance"), value: formatMoney(profile.khata.balanceDue), tone: Number(profile.khata.balanceDue) > 0 ? "bad" : "neutral" },
        ]}
      />

      <div className="grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-8 xl:col-start-2">
          <Section
            title={t("farmers.fieldsTitle")}
            actions={
              <button type="button" className={`${ui.ghost}`} onClick={() => setAddingField(true)}>
                <Plus size={16} aria-hidden /> {t("farmers.addField")}
              </button>
            }
          >
            {profile.fields.length === 0 ? (
              <Empty>{t("farmers.noFields")}</Empty>
            ) : (
              <Paged rows={profile.fields} size={6}>{(page) => (
                <ul className="divide-y divide-line border-y border-line">
                  {page.map((field) => (
                    <li key={field.id} className="flex items-start justify-between gap-4 py-3">
                      <div>
                        <p className="font-medium">{field.label}</p>
                        <p className="text-sm text-muted">{village(field)}, {field.districtName}</p>
                      </div>
                      <div className="flex shrink-0 items-start gap-3">
                      <p className="text-right">
                        {formatAcres(field.areaAcres)} {t("farmers.units.acre")}
                        {field.enteredUnit === "bigha" && <span className="block text-sm text-muted">{formatAcres(field.enteredArea)} {t("farmers.units.bigha")}</span>}
                      </p>
                      <button type="button" className={`${ui.quiet} w-9 px-0! pointer-coarse:w-11`} title={t("farmers.fixSize")} aria-label={`${t("farmers.fixSize")}: ${field.label}`} aria-haspopup="dialog" onClick={() => setResizing(field)}><Pencil size={15} aria-hidden /></button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}</Paged>
            )}
          </Section>
          {profile.toolsOut.length > 0 && (
            <Section title={t("farmers.toolsOut")}>
              <Paged rows={profile.toolsOut} size={6}>{(page) => (
                <ul className="divide-y divide-line border-y border-line">
                  {page.map((tool) => (
                    <li key={tool.checkoutId} className="flex items-center justify-between gap-4 py-3">
                      <span className="font-medium">{tool.toolCode}</span>
                      {tool.dueBackAt && <span className="text-sm text-muted">{t("tools.due")} <Day day={tool.dueBackAt} /></span>}
                    </li>
                  ))}
                </ul>
              )}</Paged>
            </Section>
          )}
        </div>

        <Section className="xl:col-start-1 xl:row-start-1" title={<>{t("farmers.bookingsTitle")} <span className="font-normal text-muted">{profile.bookings.total}</span></>}>
          {profile.bookings.recent.length === 0 ? (
            <Empty>{t("farmers.noBookings")}</Empty>
          ) : (
            <Paged rows={profile.bookings.recent}>{(page) => (
              <table className="data">
                <thead>
                  <tr>
                    <th>{t("home.work")}</th>
                    <th>{t("board.field")}</th>
                    <th>{t("khata.payment.when")}</th>
                    <th className="num">{t("bill.quantity")}</th>
                    <th>{t("home.state")}</th>
                  </tr>
                </thead>
                <tbody>
                  {page.map((b) => (
                    <tr key={b.id} className={OPEN.includes(b.status) ? "linked" : undefined}>
                      <td>
                        {OPEN.includes(b.status)
                          ? <Link href={boardLink(b.id, b.startsAt)} className="whole font-medium">{(i18n.language === "hi" && b.serviceNameHi) || b.serviceName}</Link>
                          : <span className="font-medium">{(i18n.language === "hi" && b.serviceNameHi) || b.serviceName}</span>}
                        <span className="block text-sm text-muted"># {b.id}</span>
                      </td>
                      <td>{b.fieldLabel}<span className="md:hidden">{b.fieldLabel && ", "}{b.startsAt ? <When at={b.startsAt} /> : <Day day={b.preferredDate} />}, {formatAcres(b.estimatedQuantity)} {t(`khata.unit.${b.billingUnit}`, { count: Number(b.estimatedQuantity) })}</span></td>
                      <td className="wide-only whitespace-nowrap">{b.startsAt ? <When at={b.startsAt} /> : <Day day={b.preferredDate} />}</td>
                      <td className="num wide-only whitespace-nowrap">{formatAcres(b.estimatedQuantity)} {t(`khata.unit.${b.billingUnit}`, { count: Number(b.estimatedQuantity) })}</td>
                      <td className="end"><Badge tone={STATUS_TONE[b.status] ?? "neutral"}>{t(`portal.statuses.${b.status}`, b.status)}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}</Paged>
          )}
        </Section>
      </div>
    </div>
  );
}
