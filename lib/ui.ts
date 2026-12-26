/** Looks that every screen repeats. Bigger pieces (headers, sections, tables, badges) are in components/kit.tsx. */
const button =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold whitespace-nowrap pointer-coarse:min-h-11 disabled:cursor-not-allowed disabled:opacity-55";
export const ui = {
  primary: `${button} px-4 bg-brand-600 text-white hover:bg-brand-700`,
  secondary: `${button} px-4 border border-line-strong bg-surface text-ink hover:bg-canvas`,
  /** For small actions inside a row or beside a heading. */
  ghost: `${button} px-3 bg-brand-50 text-brand-700 hover:bg-brand-100`,
  /** For the action a person needs least, such as cancel or decline. */
  quiet: `${button} px-3 bg-canvas text-ink hover:bg-line`,
  danger: `${button} px-4 border border-danger/40 bg-surface text-danger hover:bg-danger-50`,
  /** Only for something that must stand apart from the page, such as a map or the day board. Never inside another card. */
  card: "rounded-lg border border-line bg-surface",
  input:
    "control min-h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-ink pointer-coarse:min-h-11 aria-invalid:border-danger",
} as const;
