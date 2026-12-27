"use client";
import { Command as CommandPrimitive } from "cmdk";
import { Check, ChevronDown, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { ui } from "@/lib/ui";

type Village = { id: number; name: string; nameHi: string | null };

/** Several villages from a list that can be searched in English or Hindi. The chosen ones stay in view as tags. */
export function VillagesPicker({ villages, value, invalid, onChange }: { villages: Village[]; value: number[]; invalid: boolean; onChange: (ids: number[]) => void }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const list = useRef<HTMLDivElement>(null);
  // On a small screen the whole list comes into view when it opens.
  useEffect(() => { if (open) list.current?.scrollIntoView({ block: "nearest" }); }, [open]);
  const label = (village: Village) => (i18n.language === "hi" && village.nameHi) || village.name;
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((each) => each !== id) : [...value, id]);
  const chosen = villages.filter((village) => value.includes(village.id));
  return (
    <div className="grid gap-2">
      <Command label={t("replan.villages")} vimBindings={false} className="relative h-auto overflow-visible bg-transparent">
        <CommandPrimitive.Input
          value={search} onValueChange={(next) => { setSearch(next); setOpen(true); }} placeholder={t("replan.findVillage")} aria-invalid={invalid}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)}
          onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); else if (event.key === "ArrowDown") setOpen(true); else if (event.key === "Enter" && !open) event.stopPropagation(); }}
          className={`${ui.input} pr-10 text-sm`}
        />
        <ChevronDown aria-hidden size={17} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted" />
        {open && (
          // The box keeps the cursor while villages are tapped, so the list stays open for the next one.
          <CommandList ref={list} style={{ maxHeight: "13.5rem", overflowY: "auto" }} onMouseDown={(event) => event.preventDefault()} className="absolute top-full left-0 z-30 mt-1 w-full overscroll-contain rounded-lg border border-border bg-popover shadow-md">
            <CommandEmpty>{t("replan.noVillage")}</CommandEmpty>
            <CommandGroup>
              {villages.map((village) => {
                const on = value.includes(village.id);
                return (
                  <CommandItem key={village.id} value={String(village.id)} keywords={[village.name, village.nameHi ?? ""]} onSelect={() => { toggle(village.id); setSearch(""); }} className="gap-2.5 pointer-coarse:min-h-11">
                    <span aria-hidden className={`grid size-4 shrink-0 place-items-center rounded border ${on ? "border-brand-600 bg-brand-600" : "border-line-strong bg-surface"}`}>{on && <Check className="size-3 text-white" strokeWidth={3} />}</span>
                    <span className={on ? "font-medium" : ""}>{label(village)}</span>
                    {on && <span className="sr-only">{t("replan.isChosen")}</span>}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        )}
      </Command>
      {chosen.length > 0 && (
        <ul className="flex flex-wrap items-center gap-1.5">
          {chosen.map((village) => (
            <li key={village.id} className="inline-flex items-center gap-1 rounded-full bg-brand-50 pl-3 text-sm font-medium text-brand-800">
              {label(village)}
              <button type="button" className="grid size-7 place-items-center rounded-full hover:bg-brand-100 pointer-coarse:size-11" aria-label={t("replan.leaveOut", { name: label(village) })} onClick={() => toggle(village.id)}><X aria-hidden size={14} /></button>
            </li>
          ))}
          {chosen.length > 1 && <li><button type="button" className="px-2 text-sm font-medium text-muted hover:text-ink hover:underline pointer-coarse:min-h-11" onClick={() => onChange([])}>{t("replan.clear")}</button></li>}
        </ul>
      )}
    </div>
  );
}
