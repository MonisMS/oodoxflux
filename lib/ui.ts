/** Looks that every screen repeats. Bigger pieces (headers, sections, tables, badges) are in components/kit.tsx. */
const button =
  "inline-flex items-center justify-center gap-2 rounded-lg border text-sm font-semibold whitespace-nowrap shadow-xs active:translate-y-px pointer-coarse:min-h-11 disabled:cursor-not-allowed disabled:opacity-55";
const full = `${button} min-h-10 px-4`;
const small = `${button} min-h-9 px-3`;
/** Every button has an edge, so nobody takes it for a label. components/ui/button.tsx has the same look. */
export const ui = {
  /** The one thing to do on this screen or form. */
  primary: `${full} border-transparent bg-brand-600 text-white hover:bg-brand-700`,
  secondary: `${full} border-line-strong bg-surface text-ink hover:bg-canvas`,
  /** For the main action inside a row or beside a heading. */
  ghost: `${small} border-brand-600/25 bg-brand-50 text-brand-800 hover:border-brand-600/50 hover:bg-brand-100`,
  /** For the action a person needs least, such as leaving someone out. */
  quiet: `${small} border-line-strong bg-surface text-ink hover:bg-canvas`,
  /** For going back or cancelling, beside a button that matters. */
  plain: "inline-flex min-h-10 items-center justify-center rounded-lg px-3 text-sm font-semibold text-muted hover:text-ink hover:underline pointer-coarse:min-h-11 disabled:opacity-55",
  danger: `${full} border-danger/45 bg-surface text-danger hover:bg-danger-50`,
  /** Takes something away from inside a row. */
  remove: `${small} border-danger/45 bg-surface text-danger hover:bg-danger-50`,
  /** Only for something that must stand apart from the page, such as a map or the day board. Never inside another card. */
  card: "rounded-lg border border-line bg-surface",
  input:
    "control min-h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-ink pointer-coarse:min-h-11 aria-invalid:border-danger",
} as const;
