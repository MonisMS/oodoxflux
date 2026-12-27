"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Face, PageHeader, Pager, Segments, Sheet } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import {
  FARMERS_PER_PAGE,
  farmerListQuerySchema,
  mobileDigits,
  PHONE_PATTERN,
  type FarmerListQuery,
  type FarmerListItem,
  type FarmerProfile,
  type GroupOption,
  type LanguageCode,
  type VillageItem,
} from "@/shared/schemas/farmers";
import { VillagePicker, villageLabel } from "./VillagePicker";

export function FarmersScreen({
  initialQuery,
  initialItems,
  initialTotal,
  villages,
  groups,
}: {
  initialQuery: FarmerListQuery;
  initialItems: FarmerListItem[];
  initialTotal: number;
  villages: VillageItem[];
  groups: GroupOption[];
}) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  // The address holds the search, so the back button opens the same list.
  const params = useSearchParams();
  const asked = farmerListQuerySchema.safeParse(Object.fromEntries(params));
  const query: FarmerListQuery = { ...(asked.success ? asked.data : { sort: "newest" as const, page: 1 }), pageSize: FARMERS_PER_PAGE };
  const { page, sort, q = "", villageId: villageFilter = "" } = query;
  const isInitial = JSON.stringify([initialQuery.q ?? "", initialQuery.villageId ?? "", initialQuery.sort, initialQuery.page]) === JSON.stringify([q, villageFilter, sort, page]);
  const list = useQuery({
    queryKey: ["farmers", "list", q, villageFilter, sort, page],
    queryFn: () => call<{ items: FarmerListItem[]; total: number }>(`/api/farmers?${new URLSearchParams({ sort, page: String(page), pageSize: String(FARMERS_PER_PAGE), ...(q && { q }), ...(villageFilter && { villageId: String(villageFilter) }) })}`),
    ...(isInitial && { initialData: { items: initialItems, total: initialTotal } }), staleTime: 5_000, placeholderData: keepPreviousData,
  });
  const { items, total } = list.data ?? { items: [], total: 0 };
  const loading = list.isFetching;
  /** Changes the search. Anything but a new page starts again at the first one. */
  function show(change: Record<string, string>) {
    const next = new URLSearchParams(params);
    next.delete("page");
    for (const [key, value] of Object.entries(change)) if (value) next.set(key, value); else next.delete(key);
    window.history.replaceState(null, "", next.size ? `?${next}` : window.location.pathname);
  }
  const [showAdd, setShowAdd] = useState(false);

  // Add farmer form state
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [villageId, setVillageId] = useState<number | "">("");
  const [farmerGroupId, setFarmerGroupId] = useState<number | "">("");
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>("hi");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  function handleSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    show({ q: String(new FormData(e.currentTarget).get("q")).trim() });
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError("");
    setFields({});
    if (!villageId) {
      setFields({ villageId: "farmers.chooseVillage" });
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
  function openAdd(withPhone = phone) {
    setError("");
    setFields({});
    setPhone(withPhone);
    setShowAdd(true);
  }
  const typedPhone = PHONE_PATTERN.test(mobileDigits(q)) ? mobileDigits(q) : "";
  const listError = list.error instanceof ApiError ? (list.error.status === 0 ? t("errors.noConnection") : t(`api.${list.error.code}`, list.error.message)) : "";

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t("menu.farmers")}
        note={t("farmers.count", { count: total })}
        actions={
          <button
            type="button"
            className={ui.primary}
            onClick={() => openAdd()}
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
              {fields.fullName && <span className="mt-1 block text-danger">{t(fields.fullName)}</span>}
            </label>
            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("auth.phone")}</span>
              <input name="phone" autoComplete="off"
                type="tel"
                inputMode="numeric"
                value={phone}
                onChange={(e) => setPhone(mobileDigits(e.target.value))}
                placeholder="9876543210"
                aria-invalid={Boolean(fields.phone)}
                className={ui.input}
              />
              {fields.phone && <span className="mt-1 block text-danger">{t(fields.phone)}</span>}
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
              {fields.villageId && <span className="mt-1 block text-danger">{t(fields.villageId)}</span>}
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
      {listError && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">{listError}</p>}

      <div data-paged className="scroll-mt-20" aria-busy={loading}>
        <form role="search" onSubmit={handleSearch} className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1 max-sm:basis-[60%] sm:max-w-sm">
            <Search size={17} aria-hidden className="pointer-events-none absolute inset-y-0 left-3 my-auto text-muted" />
            <input name="q" autoComplete="off"
              type="search"
              defaultValue={q}
              maxLength={100}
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
              onChange={(next) => show({ villageId: String(next) })}
              allowAll
            />
          </div>
          <select name="sort"
            aria-label={t("farmers.sort")}
            value={sort}
            onChange={(e) => show({ sort: e.target.value })}
            className={`${ui.input} w-36! max-sm:flex-1 max-sm:min-w-[40%]`}
          >
            <option value="newest">{t("farmers.sortNewest")}</option>
            <option value="name">{t("farmers.sortName")}</option>
            <option value="owes">{t("farmers.sortOwes")}</option>
          </select>
        </form>

        {list.data && items.length === 0 ? (
          <Empty>
            <p>{t("farmers.none")}</p>
            {typedPhone && <button type="button" className={`${ui.secondary} mt-3`} onClick={() => openAdd(typedPhone)}><Plus size={17} aria-hidden /> {t("farmers.addWith", { phone: typedPhone })}</button>}
          </Empty>
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>{t("farmers.name")}</th>
                <th>{t("auth.phone")}</th>
                <th>{t("farmers.village")}</th>
                <th>{t("menu.groups")}</th>
                <th className="num">{t("khata.due")}</th>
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
                  <td className="wide-only"><a href={`tel:+91${farmer.phone}`} className="relative z-10 underline-offset-2 hover:underline">{farmer.phone}</a></td>
                  <td className="wide-only">{villageLabel({ name: farmer.villageName, nameHi: farmer.villageNameHi }, i18n.language)}</td>
                  <td className="text-muted">{farmer.groupName}</td>
                  <td className="num end whitespace-nowrap">
                    {Number(farmer.due) < 0 ? <span className="text-brand-700">{t("khata.advance", { amount: rupees(-Number(farmer.due)) })}</span>
                      : Number(farmer.due) > 0 ? <strong className="font-semibold">{rupees(farmer.due)}</strong> : <span className="text-muted max-md:hidden">{rupees(0)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <Pager page={page} size={FARMERS_PER_PAGE} total={total} busy={loading} onPage={(next) => show({ page: String(next) })} />
      </div>
    </div>
  );
}
