// Area and money formatting helpers. Decimal strings are converted with BigInt arithmetic,
// never JavaScript floating-point math.

export type AreaUnit = "acre" | "bigha";

const AREA_DECIMALS = 2;

/** Parses a non-negative decimal into an integer scaled by 10^decimals ("12.5", 2 -> 1250n). */
function toScaledInteger(value: string | number, decimals: number): bigint {
  const text = String(value).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new RangeError(`"${text}" is not a positive decimal number`);
  }
  const [, whole = "0", fraction = ""] = match;
  if (fraction.length > decimals) {
    throw new RangeError(`"${text}" has more than ${decimals} decimal places`);
  }
  return BigInt(whole + fraction.padEnd(decimals, "0"));
}

const ZERO = BigInt(0);
const TEN = BigInt(10);
const TWO = BigInt(2);
const HUNDRED = BigInt(100);

/** Parses a non-negative decimal with arbitrary precision, stripping trailing fractional zeros. */
function parseDecimalScaled(value: string | number): { scaled: bigint; decimals: number } {
  const text = String(value).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new RangeError(`"${text}" is not a positive decimal number`);
  }
  const [, whole = "0", fraction = ""] = match;
  const trimmedFraction = fraction.replace(/0+$/, "");
  return {
    scaled: BigInt(whole + trimmedFraction),
    decimals: trimmedFraction.length,
  };
}

/** Formats an integer scaled by 10^2 as a decimal string (300 -> "3.00"). */
function fromHundredths(hundredths: bigint): string {
  const whole = hundredths / HUNDRED;
  const fraction = (hundredths % HUNDRED).toString().padStart(AREA_DECIMALS, "0");
  return `${whole}.${fraction}`;
}

/**
 * Converts the area a farmer gave into acres, rounded half up to 2 decimals.
 * toAcres("12", "bigha", "0.2750") -> "3.30"
 */
export function toAcres(
  enteredArea: string | number,
  enteredUnit: AreaUnit,
  acresPerBigha?: string | number,
): string {
  const areaHundredths = toScaledInteger(enteredArea, AREA_DECIMALS);
  if (enteredUnit === "acre") {
    return fromHundredths(areaHundredths);
  }
  if (acresPerBigha === undefined) {
    throw new RangeError("acresPerBigha is required to convert bigha to acres");
  }
  const { scaled: factor, decimals: factorDecimals } = parseDecimalScaled(acresPerBigha);
  if (factor <= ZERO) {
    throw new RangeError("acresPerBigha must be greater than zero");
  }
  // area (x10^2) * factor (x10^factorDecimals); round half up back to x10^2.
  const fullScale = TEN ** BigInt(factorDecimals);
  const halfScale = fullScale / TWO;
  const acresHundredths = (areaHundredths * factor + halfScale) / fullScale;
  if (areaHundredths > ZERO && acresHundredths === ZERO) {
    throw new RangeError("The area is smaller than 0.01 acre");
  }
  return fromHundredths(acresHundredths);
}

/** Safely previews bigha-to-acres conversion while typing; returns null for incomplete input. */
export function previewAcres(
  enteredArea: string,
  enteredUnit: AreaUnit,
  acresPerBigha?: string | null,
): string | null {
  const text = enteredArea.trim();
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text) || Number(text) <= 0) return null;
  if (enteredUnit === "bigha" && !acresPerBigha) return null;
  try {
    return formatAcres(toAcres(text, enteredUnit, acresPerBigha ?? undefined));
  } catch {
    return null;
  }
}

/** Trims trailing zeros on a decimal area string: "3.30" -> "3.3", "3.00" -> "3". */
export function formatAcres(acres: string): string {
  return /^\d+\.\d+$/.test(acres) ? acres.replace(/\.?0+$/, "") : acres;
}

/** Groups digits the Indian way: the last three, then pairs ("1234567" -> "12,34,567"). */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ",");
  return `${rest},${digits.slice(-3)}`;
}

/** Formats a decimal string as Indian rupees without using JavaScript floats. */
export function formatMoney(amount: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!match) return amount;
  const [, rawSign = "", whole = "0", fraction = ""] = match;
  const paise = fraction.padEnd(2, "0").slice(0, 2);
  const normalizedWhole = whole.replace(/^0+(?=\d)/, "");
  const sign = normalizedWhole === "0" && paise === "00" ? "" : rawSign;
  const grouped = groupIndian(normalizedWhole);
  return `${sign}₹${grouped}${paise === "00" ? "" : `.${paise}`}`;
}
