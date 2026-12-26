"use client";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Face, PageHeader, Segments, Sheet } from "@/components/kit";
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

  const problem = error && (
    <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">
      {error}
    </p>
  );
  const go = (next: number) => {
    setPage(next);
    void refresh(q, villageFilter, sort, next);
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t("menu.farmers")}
        note={t("farmers.count", { count: total })}
        actions={
          <button
            type="button"
            className={ui.primary}
            onClick={() => {
              setError("");
              setFields({});
              setShowAdd(true);
            }}
          >
            <Plus size={17} aria-hidden /> {t("farmers.add")}
          </button>
        }
      />

      <Sheet title={t("farmers.addTitle")} open={showAdd} onClose={() => setShowAdd(false)}>
        <form onSubmit={handleAdd} className="grid gap-5" noValidate>
          {problem}
          <div className="grid gap-4">
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("farmers.name")}</span>
              <input name="fullName" autoComplete="off"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                aria-invalid={Boolean(fields.fullName)}
                className={ui.input}
              />
              {fields.fullName && <span className="mt-1 block text-danger">{fields.fullName}</span>}
            </label>
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("auth.phone")}</span>
              <input name="phone" autoComplete="off"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                aria-invalid={Boolean(fields.phone)}
                className={ui.input}
              />
              {fields.phone && <span className="mt-1 block text-danger">{fields.phone}</span>}
            </label>
            <div className="text-sm font-medium">
              <label htmlFor="new-farmer-village" className="mb-1.5 block">
                {t("farmers.village")}
              </label>
              <VillagePicker
                id="new-farmer-village"
                villages={villages}
                value={villageId}
                onChange={setVillageId}
                invalid={Boolean(fields.villageId)}
              />
              {fields.villageId && <span className="mt-1 block text-danger">{fields.villageId}</span>}
            </div>
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("farmers.groupOptional")}</span>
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
            <button type="submit" disabled={saving} className={ui.primary}>
              {saving ? t("auth.wait") : t("farmers.save")}
            </button>
            <button type="button" className={ui.secondary} onClick={() => setShowAdd(false)}>
              {t("farmers.cancel")}
            </button>
          </div>
        </form>
      </Sheet>
      {!showAdd && problem}

      <div>
        <form role="search" onSubmit={handleSearch} className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1 max-sm:basis-[60%] sm:max-w-sm">
            <Search size={17} aria-hidden className="pointer-events-none absolute inset-y-0 left-3 my-auto text-muted" />
            <input name="q" autoComplete="off"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("farmers.searchHint")}
              aria-label={t("farmers.search")}
              className={`${ui.input} pl-9`}
            />
          </div>
          <button type="submit" disabled={loading} className={ui.secondary}>
            {loading ? t("auth.wait") : t("farmers.find")}
          </button>
          <div className="w-44 max-sm:flex-1 max-sm:min-w-[40%] sm:ml-auto">
            <VillagePicker
              label={t("farmers.village")}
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
          <select name="sort"
            aria-label={t("farmers.sort")}
            value={sort}
            onChange={(e) => {
              const next = e.target.value as "name" | "newest";
              setSort(next);
              setPage(1);
              void refresh(q, villageFilter, next, 1);
            }}
            className={`${ui.input} w-32! max-sm:flex-1 max-sm:min-w-[40%]`}
          >
            <option value="name">{t("farmers.sortName")}</option>
            <option value="newest">{t("farmers.sortNewest")}</option>
          </select>
        </form>

        {items.length === 0 ? (
          <Empty>{t("farmers.none")}</Empty>
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>{t("farmers.name")}</th>
                <th>{t("auth.phone")}</th>
                <th>{t("farmers.village")}</th>
                <th>{t("menu.groups")}</th>
                <th className="num">{t("farmers.fields")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((farmer) => (
                <tr key={farmer.id} className="linked">
                  <td>
                    <span className="flex items-center gap-3"><Face name={farmer.fullName} /><span>
                    <Link href={`/office/farmers/${farmer.id}`} className="whole font-medium">
                      {farmer.fullName}
                    </Link>
                    <span className="block text-sm text-muted md:hidden">{farmer.phone} · {villageLabel({ name: farmer.villageName, nameHi: farmer.villageNameHi }, i18n.language)}</span>
                    </span></span>
                  </td>
                  <td className="wide-only">{farmer.phone}</td>
                  <td className="wide-only">{villageLabel({ name: farmer.villageName, nameHi: farmer.villageNameHi }, i18n.language)}</td>
                  <td className="text-muted">{farmer.groupName}</td>
                  <td className="num end">
                    <span className="max-md:hidden">{farmer.fieldCount}</span>
                    <span className="text-sm text-muted md:hidden">{t("farmers.fieldCount", { count: farmer.fieldCount })}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {total > PAGE_SIZE && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-muted">{t("farmers.pageOf", { page, totalPages })}</span>
            <div className="flex gap-2">
              <button type="button" className={ui.secondary} disabled={loading || page <= 1} onClick={() => go(Math.max(1, page - 1))}>
                {t("farmers.prevPage")}
              </button>
              <button type="button" className={ui.secondary} disabled={loading || page >= totalPages} onClick={() => go(Math.min(totalPages, page + 1))}>
                {t("farmers.nextPage")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
