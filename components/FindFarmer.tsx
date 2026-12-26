"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarPlus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { call } from "@/lib/api-client";
import { mobileDigits, PHONE_PATTERN, type FarmerListItem } from "@/shared/schemas/farmers";
import type { MENU, Role } from "@/shared/roles";

const SHOWN = 6;

/** Finds a farmer from any office page. Open it with the button or Ctrl K. */
export function FindFarmer({ pages, phone = false }: { pages: (typeof MENU)[Role]; /** The small button in the top bar. */ phone?: boolean }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    // Two of these buttons are on the page, so only one listens.
    if (phone) return;
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      setOpen((now) => !now);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [phone]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 200);
    return () => clearTimeout(timer);
  }, [typed]);

  // A number may be typed with spaces or +91.
  const digits = /^[\d\s+()-]+$/.test(search) ? mobileDigits(search) : "";
  const list = useQuery({
    queryKey: ["farmers", "find", digits || search], enabled: open && search.length > 0, placeholderData: keepPreviousData,
    queryFn: () => call<{ items: FarmerListItem[]; total: number }>(`/api/farmers?${new URLSearchParams({ q: digits || search, sort: "match", pageSize: String(SHOWN) })}`),
  });
  const farmers = search && list.data ? list.data.items : [];
  const settled = search === typed.trim() && !list.isFetching;
  const screens = search && !digits ? pages.filter((page) => t(page.label).toLowerCase().includes(search.toLowerCase())).slice(0, 3) : [];
  const isNew = settled && list.isSuccess && farmers.length === 0 && PHONE_PATTERN.test(digits);

  // Enter opens the first answer, so a page name that shows up sooner must not stay chosen.
  const best = farmers[0] ? `farmer ${farmers[0].id}` : isNew ? "new" : (screens[0]?.href ?? "");
  const [chosen, setChosen] = useState("");
  const [from, setFrom] = useState("");
  const answer = `${search}|${settled}|${best}`;
  if (answer !== from) { setFrom(answer); setChosen(best); }

  function change(next: boolean) {
    setOpen(next);
    if (!next) { setTyped(""); setSearch(""); }
  }
  function go(href: string) {
    // These answers are for what was typed before.
    if (!settled) return;
    change(false);
    router.push(href);
  }
  return (
    <>
      {phone ? (
        <button type="button" aria-label={t("find.title")} onClick={() => setOpen(true)} className="grid size-11 place-items-center rounded-lg"><Search size={21} aria-hidden /></button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-10 w-full items-center gap-2.5 rounded-lg border border-white/20 bg-white/5 px-2.5 text-left text-sm">
          <Search size={16} aria-hidden /> <span className="flex-1">{t("find.title")}</span> <kbd aria-hidden className="font-sans text-xs opacity-70">Ctrl K</kbd>
        </button>
      )}
      <Dialog open={open} onOpenChange={change}>
        <DialogContent showCloseButton={false} className="top-[10dvh] translate-y-0 gap-0 overflow-hidden border-border p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">{t("find.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("find.help")}</DialogDescription>
          <Command shouldFilter={false} value={chosen} onValueChange={setChosen} label={t("find.title")} className="**:data-[slot=command-input-wrapper]:h-14 **:data-[slot=command-input-wrapper]:border-border **:data-[slot=command-input-wrapper]:px-4">
            <CommandInput value={typed} onValueChange={setTyped} maxLength={60} placeholder={t("find.help")} className="text-base focus-visible:outline-none!" />
            <CommandList className="max-h-[60dvh]" aria-busy={!settled}>
              {farmers.length > 0 && (
                <CommandGroup heading={t("menu.farmers")}>
                  {farmers.map((farmer) => (
                    <CommandItem key={farmer.id} value={`farmer ${farmer.id}`} onSelect={() => go(`/office/farmers/${farmer.id}`)} className="min-h-12 justify-between gap-4 px-3">
                      <span className="grid min-w-0"><span className="truncate text-base font-medium">{farmer.fullName}</span><span className="truncate text-muted-foreground">{(i18n.language === "hi" && farmer.villageNameHi) || farmer.villageName}</span></span>
                      <span className="shrink-0 tabular-nums">{farmer.phone}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {isNew && (
                <CommandGroup heading={t("requests.newNumber")}>
                  <CommandItem value="new" onSelect={() => go(`/office/new-booking?phone=${digits}`)} className="min-h-12 px-3 text-base"><CalendarPlus aria-hidden /> {t("find.book", { phone: digits })}</CommandItem>
                </CommandGroup>
              )}
              {screens.length > 0 && (
                <CommandGroup heading={t("find.pages")}>
                  {screens.map((page) => <CommandItem key={page.href} value={page.href} onSelect={() => go(page.href)} className="min-h-10 px-3">{t(page.label)}</CommandItem>)}
                </CommandGroup>
              )}
            </CommandList>
            {!search ? <p className="px-4 py-5 text-sm text-muted-foreground">{t("find.start")}</p>
              : list.isError ? <p role="alert" className="px-4 py-5 text-sm text-danger">{t("errors.noConnection")}</p>
              : settled && !farmers.length && !isNew && !screens.length ? <p role="status" className="px-4 py-5 text-sm text-muted-foreground">{t("khata.nobody")}</p>
              : settled && (list.data?.total ?? 0) > SHOWN && <p className="border-t border-border px-4 py-2.5 text-sm text-muted-foreground">{t("find.more", { count: list.data!.total - SHOWN })}</p>}
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
