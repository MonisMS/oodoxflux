/** Looks that every screen repeats. Use these, so buttons and cards match everywhere. */
export const ui = {
  primary:
    "primary inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60",
  secondary:
    "secondary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-60",
  card: "panel rounded-2xl border border-line bg-surface",
  input: "control min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-ink aria-invalid:border-danger",
} as const;
