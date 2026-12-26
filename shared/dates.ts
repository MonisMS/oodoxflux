// The database keeps UTC. Days are always India days, wherever the server runs.
const ZONE = "Asia/Kolkata";
const OFFSET = 5.5 * 3_600_000; // India has no daylight saving.

/** The India day of a moment, as 2026-06-25. */
export const indiaDay = (at: Date | number) => new Date(Number(at) + OFFSET).toISOString().slice(0, 10);
/** The same day as a plain number: quicker when comparing many times. */
export const indiaDayNumber = (at: number) => Math.floor((at + OFFSET) / 86_400_000);
/** Hours since midnight in India, such as 6.5 for 6:30 am. */
export const indiaHour = (at: Date | number) => ((Number(at) + OFFSET) % 86_400_000) / 3_600_000;
/** A moment from an India day and hour. */
export const fromIndia = (day: string, hour: number) => new Date(Date.parse(`${day}T00:00:00+05:30`) + hour * 3_600_000);

const locale = (language: string) => (language === "hi" ? "hi-IN" : "en-IN");
export const dateText = (at: Date, language: string) =>
  at.toLocaleDateString(locale(language), { timeZone: ZONE, day: "numeric", month: "short" });
export const timeText = (at: Date, language: string, clock: "12h" | "24h" = "12h") =>
  at.toLocaleTimeString(locale(language), clock === "24h" ? { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : { timeZone: ZONE, hour: "numeric", minute: "2-digit", hour12: true });
