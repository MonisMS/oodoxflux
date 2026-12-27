/** Booking quantities are numeric(8,2). Assign the extra hundredths to the first crews. */
export function splitWork(total: number, count: number): number[] {
  const units = Math.round((total + Number.EPSILON * total) * 100);
  if (!Number.isSafeInteger(units) || units < count || !Number.isInteger(count) || count < 1) return [];
  const base = Math.floor(units / count);
  return Array.from({ length: count }, (_, index) => (base + Number(index < units % count)) / 100);
}
