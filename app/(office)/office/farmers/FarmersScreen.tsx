"use client";
import { Search, SlidersHorizontal, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type {
  FarmerListItem,
  FarmerProfile,
  GroupOption,
  LanguageCode,
  VillageItem,
} from "@/shared/schemas/farmers";
import { VillagePicker, villageLabel } from "./VillagePicker";

const PAGE_SIZE = 25;

export function FarmersScreen({
  initialItems,
  initialTotal,
  villages,
  groups,
}: {
  initialItems: FarmerListItem[];
  initialTotal: number;
  villages: VillageItem[];
  groups: GroupOption[];
}) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [q, setQ] = useState("");
  const [villageFilter, setVillageFilter] = useState<number | "">("");
  const [sort, setSort] = useState<"name" | "newest">("name");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const refreshSeqRef = useRef(0);
  const [showAdd, setShowAdd] = useState(false);

  // Add farmer form state
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [villageId, setVillageId] = useState<number | "">(villages[0]?.id ?? "");
  const [farmerGroupId, setFarmerGroupId] = useState<number | "">("");
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>("hi");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  async function refresh(nextQ = q, nextVillage = villageFilter, nextSort = sort, nextPage = page) {
    const seq = ++refreshSeqRef.current;
    setError("");
    setLoading(true);
    try {
      const params = new URLSearchParams({
        sort: nextSort,
        page: String(nextPage),
        pageSize: String(PAGE_SIZE),
      });
      if (nextQ.trim()) params.set("q", nextQ.trim());
      if (nextVillage) params.set("villageId", String(nextVillage));
      const data = await call<{ items: FarmerListItem[]; total: number }>(`/api/farmers?${params}`);
      if (seq !== refreshSeqRef.current) return;
      setItems(data.items);
      setTotal(data.total);
    } catch (err) {
      if (seq !== refreshSeqRef.current) return;
      if (err instanceof ApiError) {
        setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      }
    } finally {
      if (seq === refreshSeqRef.current) setLoading(false);
    }
  }

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    await refresh(q, villageFilter, sort, 1);
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError("");
    setFields({});
    if (!villageId) {
      setFields({ villageId: t("farmers.chooseVillage") });
      return;
    }
    setSaving(true);
    try {
      const created = await call<FarmerProfile>("/api/farmers", {
        body: {
          fullName,
          phone,
          villageId,
          farmerGroupId: farmerGroupId || null,
          preferredLanguage,
        },
      });
      setShowAdd(false);
      setFullName("");
      setPhone("");
      router.push(`/office/farmers/${created.id}`);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      setFields(err.fields);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("menu.farmers")}</h1>
          <p className="text-sm text-muted">{t("farmers.count", { count: total })}</p>
        </div>
        <button
          type="button"
          className={ui.primary}
          onClick={() => {
            setError("");
            setFields({});
            setShowAdd((open) => !open);
          }}
        >
          {showAdd ? t("farmers.cancel") : t("farmers.add")}
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      {showAdd && (
        <form onSubmit={handleAdd} className={`${ui.card} space-y-4 p-5`} noValidate>
          <h2 className="text-lg font-semibold">{t("farmers.addTitle")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("farmers.name")}</span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                aria-invalid={Boolean(fields.fullName)}
                className={ui.input}
              />
              {fields.fullName && <span className="mt-1 block text-xs text-danger">{fields.fullName}</span>}
            </label>
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("auth.phone")}</span>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                aria-invalid={Boolean(fields.phone)}
                className={ui.input}
              />
              {fields.phone && <span className="mt-1 block text-xs text-danger">{fields.phone}</span>}
            </label>
            <div className="text-sm font-medium">
              <label htmlFor="new-farmer-village" className="mb-1 block">
                {t("farmers.village")}
              </label>
              <VillagePicker
                id="new-farmer-village"
                villages={villages}
                value={villageId}
                onChange={setVillageId}
                invalid={Boolean(fields.villageId)}
              />
              {fields.villageId && <span className="mt-1 block text-xs text-danger">{fields.villageId}</span>}
            </div>
            <label className="block text-sm font-medium">
              <span className="mb-1 block">{t("farmers.groupOptional")}</span>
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
          <div className="flex gap-3">
            <button type="submit" disabled={saving} className={ui.primary}>
              {saving ? t("auth.wait") : t("farmers.save")}
            </button>
            <button type="button" className={ui.secondary} onClick={() => setShowAdd(false)}>
              {t("farmers.cancel")}
            </button>
          </div>
        </form>
      )}

      <form onSubmit={handleSearch} className={`${ui.card} grid grid-cols-[1fr_auto] gap-2 p-4`}>
        <label className="block text-sm font-medium">
          <span className="mb-1 block">{t("farmers.search")}</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("farmers.searchHint")}
            className={ui.input}
          />
        </label>
        <details className="col-span-full">
          <summary className="flex min-h-11 items-center gap-2 font-semibold text-brand-700"><SlidersHorizontal size={18}/>{t("farmers.village")} · {t("farmers.sort")}</summary>
          <div className="grid gap-3 sm:grid-cols-2">
        <div className="text-sm font-medium">
          <label htmlFor="filter-village" className="mb-1 block">
            {t("farmers.village")}
          </label>
          <VillagePicker
            id="filter-village"
            villages={villages}
            value={villageFilter}
            onChange={(next) => {
              setVillageFilter(next);
              setPage(1);
              void refresh(q, next, sort, 1);
            }}
            allowAll
          />
        </div>
        <label className="block text-sm font-medium">
          <span className="mb-1 block">{t("farmers.sort")}</span>
          <select
            value={sort}
            onChange={(e) => {
              const next = e.target.value as "name" | "newest";
              setSort(next);
              setPage(1);
              void refresh(q, villageFilter, next, 1);
            }}
            className={ui.input}
          >
            <option value="name">{t("farmers.sortName")}</option>
            <option value="newest">{t("farmers.sortNewest")}</option>
          </select>
        </label>
          </div>
        </details>
        <button type="submit" disabled={loading} className={`${ui.primary} col-start-2 row-start-1 min-h-12 self-end px-3!`}>
          <Search size={17}/>
          {loading ? t("auth.wait") : t("farmers.find")}
        </button>
      </form>

      {items.length === 0 ? (
        <p className={`${ui.card} p-6 text-center text-muted`}>{t("farmers.none")}</p>
      ) : (
        <ul className="grid gap-3 xl:grid-cols-2">
          {items.map((farmer) => (
            <li key={farmer.id}>
              <Link
                href={`/office/farmers/${farmer.id}`}
                className={`${ui.card} flex flex-wrap items-center justify-between gap-3 p-4 hover:border-brand-600 hover:bg-brand-50/40`}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700"><UserRound size={20}/></span>
                <div className="min-w-32 flex-1">
                  <p className="text-lg font-semibold text-ink">{farmer.fullName}</p>
                  <p className="text-sm text-muted">
                    {farmer.phone} · {villageLabel({ name: farmer.villageName, nameHi: farmer.villageNameHi }, i18n.language)}
                    {farmer.groupName ? ` · ${farmer.groupName}` : ""}
                  </p>
                </div>
                <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-800">
                  {t("farmers.fieldCount", { count: farmer.fieldCount })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {total > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            className={ui.secondary}
            disabled={loading || page <= 1}
            onClick={() => {
              const next = Math.max(1, page - 1);
              setPage(next);
              void refresh(q, villageFilter, sort, next);
            }}
          >
            {t("farmers.prevPage")}
          </button>
          <span className="text-sm font-medium text-muted">
            {t("farmers.pageOf", { page, totalPages })}
          </span>
          <button
            type="button"
            className={ui.secondary}
            disabled={loading || page >= totalPages}
            onClick={() => {
              const next = Math.min(totalPages, page + 1);
              setPage(next);
              void refresh(q, villageFilter, sort, next);
            }}
          >
            {t("farmers.nextPage")}
          </button>
        </div>
      )}
    </div>
  );
}
