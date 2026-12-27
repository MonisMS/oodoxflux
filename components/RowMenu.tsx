"use client";
import { Ellipsis } from "lucide-react";
import type { ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ui } from "@/lib/ui";

/** The "⋯" of a row: what is done less often, so the row keeps one button. */
export function RowMenu({ label, disabled = false, children }: { label: string; disabled?: boolean; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={`${ui.quiet} w-9 px-0! pointer-coarse:w-11`} aria-label={label} disabled={disabled}><Ellipsis aria-hidden size={17} /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-72 border-border">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
