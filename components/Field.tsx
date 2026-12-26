import type { ReactNode } from "react";

/** A label, its input, and what is wrong with it. */
export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="grid content-start gap-1.5 text-sm font-medium">
      {label}
      {children}
      {error && <span className="font-normal text-danger">{error}</span>}
    </label>
  );
}
