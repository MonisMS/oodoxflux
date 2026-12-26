/** Rupees the Indian way: ₹1,20,000 or ₹950.50. Money is kept as text everywhere else, and never added up here. */
export const rupees = (amount: string | number) => {
  const value = Number(amount);
  return `${value < 0 ? "-" : ""}₹${Math.abs(value).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/** What one job costs from its record: meter hours without the stuck time, or acres. The same sum as the database's job_card_billable. */
export function workAmount(work: {
  unit: "hour" | "acre"; rate: string; meterStart: string; meterEnd: string; acres: string; stuckMinutes: number; stuckEngineOn: boolean;
}): { quantity: number; amount: number } {
  // Whole tenths, minutes and paise, so nothing is lost to rounding.
  const engineMinutes = (Math.round(Number(work.meterEnd) * 10) - Math.round(Number(work.meterStart) * 10)) * 6;
  const paidMinutes = Math.max(engineMinutes - (work.stuckEngineOn ? work.stuckMinutes : 0), 0);
  const hundredths = work.unit === "hour" ? Math.round((paidMinutes * 100) / 60) : Math.round(Number(work.acres) * 100);
  return { quantity: hundredths / 100, amount: Math.round((hundredths * Math.round(Number(work.rate) * 100)) / 100) / 100 };
}
/** Acres done that differ from the acres booked by more than 15% are checked before the bill. */
export const acresLookWrong = (done: number, booked: number) => booked > 0 && Math.abs(done - booked) > booked * 0.15;
