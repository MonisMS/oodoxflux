import { formatMoney } from "./format";

export { formatMoney };

/** Rupees the Indian way: ₹1,20,000 or ₹950.50. Uses exact BigInt formatting via formatMoney(). */
export const rupees = (amount: string | number): string => {
  if (typeof amount === "number") {
    return Number.isFinite(amount) ? formatMoney(fromPaise(toPaise(String(amount)))) : "₹0";
  }
  const text = amount.trim();
  if (!/^[+-]?\d*(\.\d*)?$/.test(text) || text === "" || text === "." || text === "+" || text === "-") {
    return formatMoney(text);
  }
  return formatMoney(fromPaise(toPaise(text)));
};

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);
const SIXTY = BigInt(60);
const HUNDRED = BigInt(100);

function pow10(decimals: number): bigint {
  let result = ONE;
  for (let i = 0; i < decimals; i += 1) result *= TEN;
  return result;
}

/** Divide two BigInts, rounding half away from zero to match Postgres round(numeric). */
function roundDiv(num: bigint, den: bigint): bigint {
  const negative = (num < ZERO) !== (den < ZERO);
  const absNum = num < ZERO ? -num : num;
  const absDen = den < ZERO ? -den : den;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const rounded = remainder * TWO >= absDen ? quotient + ONE : quotient;
  return negative ? -rounded : rounded;
}

/** Parse a decimal string into a scaled BigInt (half away from zero). Invalid or empty input returns 0n. */
export function toScaled(raw: string | null | undefined, decimals: number): bigint {
  const text = (raw ?? "").trim();
  if (!text) return ZERO;
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match || (match[2] === "" && (match[3] ?? "") === "")) return ZERO;
  const negative = match[1] === "-";
  const whole = match[2] || "0";
  const frac = match[3] ?? "";
  let scaled = BigInt(whole) * pow10(decimals);
  if (decimals > 0) {
    scaled += BigInt(frac.slice(0, decimals).padEnd(decimals, "0"));
    if (frac.length > decimals && Number(frac[decimals]) >= 5) scaled += ONE;
  } else if (frac.length > 0 && Number(frac[0]) >= 5) {
    scaled += ONE;
  }
  return negative ? -scaled : scaled;
}

/** Exact integer paise from a rupee text string. No floating-point math. */
export const toPaise = (value: string | null | undefined): bigint => toScaled(value, 2);

/** Format integer paise as a fixed 2-decimal rupee string (e.g. 1250n -> "12.50"). No floating-point math. */
export function fromPaise(paise: bigint): string {
  const negative = paise < ZERO;
  const abs = negative ? -paise : paise;
  return `${negative ? "-" : ""}${abs / HUNDRED}.${String(abs % HUNDRED).padStart(2, "0")}`;
}

/** What one job costs from its record: meter hours without the stuck time, or acres, raised to any minimum charge. The same sum as the database's job_card_billable. */
export function workAmount(work: {
  unit: "hour" | "acre"; rate: string; meterStart: string; meterEnd: string; acres: string; stuckMinutes: number; stuckEngineOn: boolean; minimumCharge?: string | null;
}): { quantity: number; baseAmount: number; minimumAdjustment: number; amount: number } {
  // Exact BigInt arithmetic in hundredths and paise, matching Postgres round(numeric) (half away from zero).
  const meterHundredths = toScaled(work.meterEnd, 2) - toScaled(work.meterStart, 2);
  const stuckMins = work.stuckEngineOn && Number.isFinite(work.stuckMinutes) ? BigInt(Math.max(0, Math.trunc(work.stuckMinutes))) : ZERO;
  const paidNumerator = meterHundredths * SIXTY - stuckMins * HUNDRED;
  const hourHundredths = paidNumerator > ZERO ? roundDiv(paidNumerator, SIXTY) : ZERO;
  const acreHundredths = toScaled(work.acres, 2);
  const hundredths = work.unit === "hour" ? hourHundredths : acreHundredths > ZERO ? acreHundredths : ZERO;
  const ratePaise = toPaise(work.rate);
  const basePaise = roundDiv(hundredths * ratePaise, HUNDRED);
  const minPaise = toPaise(work.minimumCharge);
  const adjustmentPaise = minPaise > ZERO && minPaise > basePaise ? minPaise - basePaise : ZERO;
  const totalPaise = basePaise + adjustmentPaise;
  return {
    quantity: Number(fromPaise(hundredths)),
    baseAmount: Number(fromPaise(basePaise)),
    minimumAdjustment: Number(fromPaise(adjustmentPaise)),
    amount: Number(fromPaise(totalPaise)),
  };
}
/** Acres done that differ from the acres booked by more than 15% are checked before the bill. */
export const acresLookWrong = (done: number, booked: number) => booked > 0 && Math.abs(done - booked) > booked * 0.15;
