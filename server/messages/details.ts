import "server-only";
import { upiAccount } from "../billing/upi";
import { rows, sql, type Tx } from "../db";
import { dateText } from "@/shared/dates";

// Many farmers read messages without internet, so the message itself must say what the page behind the link says.
// These lines go under the template's own words. They leave out the machine's number, because the office can change
// the machine without a new message.

type Language = "hi" | "en";
type Lines = (language: Language) => (string | false | null | undefined)[];

const money = (amount: string) => `₹${Number(amount).toLocaleString("en-IN")}`;
const day = (value: string, language: Language) => dateText(new Date(`${value}T12:00:00+05:30`), language);
const UNITS: Record<string, { hi: string; en: string }> = {
  acre: { hi: "एकड़", en: "acre" },
  hour: { hi: "घंटा", en: "hour" },
  day: { hi: "दिन", en: "day" },
};

/** The booking's number, field, operator and price. `skip` names what the template already says. */
export async function bookingDetails(tx: Tx, bookingId: number, skip: ("field" | "operator")[] = []): Promise<Lines> {
  const [row] = await rows<{
    field: string | null; acres: string | null; operator: string | null; phone: string | null;
    rate: string; unit: string; cost: string; rest: boolean; toolKind: string | null; deposit: string;
  }>(
    tx,
    sql`SELECT fi.label AS field, trim_scale(fi.area_acres)::text AS acres, u.full_name AS operator, u.phone, b.quoted_rate::text AS rate, rs.billing_unit AS unit,
               greatest(round(b.quoted_rate * b.estimated_quantity, 2), b.minimum_charge)::text AS cost, b.continues_booking_id IS NOT NULL AS rest,
               b.tool_kind::text AS "toolKind", rs.deposit_amount::text AS deposit
        FROM booking b JOIN rental_service rs ON rs.id = b.rental_service_id
        LEFT JOIN field fi ON fi.id = b.field_id
        LEFT JOIN operator_schedule os ON os.booking_id = b.id AND NOT os.is_cancelled
        LEFT JOIN app_user u ON u.id = os.operator_id
        WHERE b.id = ${bookingId}`,
  );
  return (language) => {
    if (!row) return [];
    const hi = language === "hi";
    const unit = UNITS[row.unit]?.[language] ?? row.unit;
    const rate = hi ? `${money(row.rate)} प्रति ${unit}` : `${money(row.rate)} per ${unit}`;
    const toolLabel = row.toolKind === "water_pump"
      ? (hi ? "वॉटर पंप" : "Water pump")
      : row.toolKind === "battery_sprayer"
        ? (hi ? "बैटरी स्प्रेयर" : "Battery sprayer")
        : null;
    return [
      toolLabel && (hi ? `औज़ार: ${toolLabel}` : `Tool: ${toolLabel}`),
      !skip.includes("field") && row.field && (hi ? `खेत: ${row.field} (${row.acres} एकड़)` : `Field: ${row.field} (${row.acres} acres)`),
      !skip.includes("operator") && row.operator && (hi ? `ऑपरेटर: ${row.operator}, ${row.phone}` : `Operator: ${row.operator}, ${row.phone}`),
      hi ? `रेट: ${rate}` : `Rate: ${rate}`,
      row.toolKind && Number(row.deposit) > 0 && (hi ? `जमा राशि (वापसी योग्य): ${money(row.deposit)}` : `Refundable deposit: ${money(row.deposit)}`),
      // The rest of a field is billed together with its first part, so its own total would mislead.
      !row.rest && (hi ? `अंदाज़न खर्च: ${money(row.cost)}। असली बिल ${row.unit === "day" ? "दिनों" : "काम"} के हिसाब से बनेगा।` : `Likely cost: ${money(row.cost)}. The bill depends on ${row.unit === "day" ? "the days you keep it" : "the work done"}.`),
      `${hi ? "बुकिंग नंबर" : "Booking number"}: DHR-${String(bookingId).padStart(4, "0")}`,
    ];
  };
}

const MOST_LINES = 4;

/** What the bill is for, when to pay, and everything the farmer owes. */
export async function billDetails(tx: Tx, invoiceId: number): Promise<Lines> {
  const [lines, [bill]] = await Promise.all([
    rows<{ description: string; amount: string }>(tx, sql`SELECT description, amount::text AS amount FROM invoice_line WHERE invoice_id = ${invoiceId} ORDER BY id`),
    rows<{ no: string; due_on: string; balance: string }>(
      tx,
      sql`SELECT i.invoice_no AS no, i.due_on::text AS due_on, fb.balance_due::text AS balance
          FROM invoice i JOIN farmer_balance fb ON fb.farmer_id = i.farmer_id WHERE i.id = ${invoiceId}`,
    ),
  ]);
  return (language) => {
    const hi = language === "hi";
    const more = lines.length - MOST_LINES;
    return [
      ...lines.slice(0, MOST_LINES).map((line) => `- ${line.description} = ${money(line.amount)}`),
      more > 0 && (hi ? `- और ${more}, पूरा हिसाब बिल में` : `- and ${more} more, see the bill`),
      `${hi ? "बिल नंबर" : "Bill number"}: ${bill!.no}`,
      hi ? `${day(bill!.due_on, language)} तक भुगतान करें` : `Please pay by ${day(bill!.due_on, language)}`,
      ...owed(bill!.balance, language),
    ];
  };
}

/** The whole balance, and where to pay it. */
export const owed = (balance: string, language: Language): string[] => {
  if (Number(balance) <= 0) return [];
  return [`${language === "hi" ? "कुल बाकी" : "Total to pay"}: ${money(balance)}`, ...payTo()];
};
export const payTo = (): string[] => {
  const upi = upiAccount();
  return upi ? [`UPI: ${upi.id} (${upi.name})`] : [];
};

/** For a farmer who cannot open the link. */
export function officeLine(language: Language): string[] {
  const phone = process.env.OFFICE_PHONE?.trim();
  return phone ? [`${language === "hi" ? "कुछ पूछना या बदलना हो तो दफ़्तर को फ़ोन करें" : "To ask or change anything, call the office"}: ${phone}`] : [];
}
