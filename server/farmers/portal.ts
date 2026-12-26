import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { SOWING_RAIN_MM } from "../rain";
import { seasonStart } from "../rain/queries";
import { indiaDay } from "@/shared/dates";
import type {
  FarmerPortalData,
  PortalAsk,
  PortalBooking,
  PortalFarmer,
  PortalInvoice,
  PortalInvoiceLine,
  PortalPayment,
} from "@/shared/schemas/portal";

export type { FarmerPortalData, PortalBooking, PortalInvoice, PortalInvoiceLine, PortalPayment };

type RowOf<T> = T & Record<string, unknown>;
const typedRows = <T>(db: Db, query: ReturnType<typeof sql>) => rows<RowOf<T>>(db, query);

/**
 * All bookings, bills and payments for ONE farmer.
 * Always pass `farmerId` straight from `readFarmerLink(db, token)` — never from client input.
 */
export async function getFarmerPortalData(db: Db, farmerId: number): Promise<FarmerPortalData> {
  const today = indiaDay(new Date());
  const start = seasonStart(today);

  const [farmerRows, askRows, bookingRows, summaryRows, invoiceRows, paymentRows] = await Promise.all([
    typedRows<PortalFarmer>(
      db,
      sql`SELECT f.full_name AS "fullName", f.phone, v.name AS "villageName", v.name_hi AS "villageNameHi"
          FROM farmer f JOIN village v ON v.id = f.village_id
          WHERE f.id = ${farmerId}`,
    ),
    // A call from their number counts too, before staff have written down who it was. An answer of no stays for two weeks.
    typedRows<PortalAsk>(
      db,
      sql`SELECT br.id, rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", br.status,
                 (br.received_at AT TIME ZONE 'Asia/Kolkata')::date::text AS "askedOn",
                 (SELECT a.details->>'preferredDate' FROM audit_log a
                  WHERE a.entity = 'booking_request' AND a.entity_id = br.id AND a.action = 'request.from_link' LIMIT 1) AS "preferredDate",
                 (SELECT jsonb_build_object('machine', a.details->'machine', 'machines', a.details->'machines') FROM audit_log a
                  WHERE a.entity = 'booking_request' AND a.entity_id = br.id AND a.action = 'request.from_link' AND a.details ? 'machines' LIMIT 1) AS "part"
          FROM booking_request br
          LEFT JOIN rental_service rs ON rs.id = br.rental_service_id
          WHERE (br.farmer_id = ${farmerId} OR (br.farmer_id IS NULL AND br.caller_phone = (SELECT phone FROM farmer WHERE id = ${farmerId})))
            AND (br.status IN ('new', 'called_back') OR (br.status = 'declined' AND br.handled_at > now() - interval '14 days'))
          ORDER BY br.received_at DESC, br.id DESC
          LIMIT 10`,
    ),
    typedRows<{
      id: number;
      serviceName: string;
      serviceNameHi: string;
      serviceCode: string;
      billingUnit: PortalBooking["billingUnit"];
      fieldLabel: string | null;
      areaAcres: string | null;
      villageName: string;
      villageNameHi: string | null;
      crop: string | null;
      toolKind: string | null;
      estimatedQuantity: string | null;
      quotedRate: string;
      minimumCharge: string | null;
      preferredDate: string;
      status: PortalBooking["status"];
      startsAt: string | null;
      endsAt: string | null;
      machines: string[];
      operatorName: string | null;
      operatorPhone: string | null;
      bookedByName: string | null;
      bookedByPhone: string | null;
      queuePosition: number | null;
      canChangeDate: boolean;
      billed: boolean;
      paid: boolean;
      rainMm: number;
      isRecent: boolean;
      answer: PortalBooking["answer"];
      isRest: boolean;
      hasRest: boolean;
    }>(
      db,
      sql`SELECT b.id, rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", rs.code AS "serviceCode",
                 rs.billing_unit AS "billingUnit",
                 fl.label AS "fieldLabel", trim_scale(fl.area_acres)::text AS "areaAcres",
                 v.name AS "villageName", v.name_hi AS "villageNameHi",
                 b.crop, b.tool_kind::text AS "toolKind",
                 trim_scale(b.estimated_quantity)::text AS "estimatedQuantity",
                 b.quoted_rate::text AS "quotedRate",
                 CASE WHEN b.minimum_charge > 0 THEN b.minimum_charge::text END AS "minimumCharge",
                 b.preferred_date::text AS "preferredDate", b.status,
                 (SELECT to_char(min(ms.starts_at + make_interval(mins => coalesce(ms.travel_minutes, 0)::int)) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                  FROM machine_schedule ms
                  WHERE ms.booking_id = b.id AND ms.kind = 'job' AND NOT ms.is_cancelled) AS "startsAt",
                 (SELECT to_char(max(ms.ends_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                  FROM machine_schedule ms
                  WHERE ms.booking_id = b.id AND ms.kind = 'job' AND NOT ms.is_cancelled) AS "endsAt",
                 coalesce((SELECT array_agg(m.code ORDER BY m.id)
                  FROM machine_schedule ms JOIN machine m ON m.id = ms.machine_id
                  WHERE ms.booking_id = b.id AND ms.kind = 'job' AND NOT ms.is_cancelled), '{}'::text[]) AS machines,
                 op.full_name AS "operatorName",
                 op.phone AS "operatorPhone",
                 b.booked_by_name AS "bookedByName",
                 b.booked_by_phone AS "bookedByPhone",
                 bq.queue_position AS "queuePosition",
                 (b.status = 'queued' AND NOT EXISTS (SELECT 1 FROM job_card jc WHERE jc.booking_id = b.id)) AS "canChangeDate",
                 bill.upto IS NOT NULL AS billed, coalesce(bill.upto <= fb.total_paid, false) AS paid,
                 (SELECT coalesce(sum(rf.mm), 0)::float8
                  FROM rainfall rf
                  WHERE rf.village_id = v.id
                    AND rf.rained_on BETWEEN ${start}::date AND ${today}::date) AS "rainMm",
                 NOT rs.is_take_home AND jc.ended_at IS NOT NULL AND (bill.issued_on IS NULL OR bill.issued_on > ${today}::date - 7) AS "isRecent",
                 CASE WHEN jc.ended_at IS NULL OR bill.upto IS NOT NULL THEN NULL
                      WHEN jc.farmer_confirmed_at IS NOT NULL THEN 'agreed'
                      WHEN jc.farmer_disputed_at IS NOT NULL THEN 'disputed' ELSE 'waiting' END AS answer,
                 b.continues_booking_id IS NOT NULL AS "isRest",
                 EXISTS (SELECT 1 FROM booking n WHERE n.continues_booking_id = b.id AND n.status <> 'cancelled') AS "hasRest"
          FROM booking b
          JOIN rental_service rs ON rs.id = b.rental_service_id
          JOIN farmer f ON f.id = b.farmer_id
          LEFT JOIN field fl ON fl.id = b.field_id
          JOIN village v ON v.id = coalesce(fl.village_id, f.village_id)
          LEFT JOIN job_card jc ON jc.booking_id = b.id
          LEFT JOIN farmer_balance fb ON fb.farmer_id = b.farmer_id
          -- Payments clear the oldest bill first, so a bill is paid once everything up to it is covered.
          LEFT JOIN LATERAL (
            SELECT max(line.upto) AS upto, max(line.issued_on) AS issued_on FROM (
              SELECT i.id, i.issued_on, sum(sum(il.amount)) OVER (ORDER BY i.issued_on, i.id) AS upto,
                     bool_or(il.job_card_id = jc.id
                          OR il.tool_checkout_id IN (SELECT id FROM tool_checkout WHERE booking_id = b.id)) AS mine
              FROM invoice i JOIN invoice_line il ON il.invoice_id = i.id
              WHERE i.farmer_id = ${farmerId} AND NOT i.is_void GROUP BY i.id
            ) line WHERE line.mine
          ) bill ON true
          LEFT JOIN booking_queue bq ON bq.booking_id = b.id AND bq.farmer_id = ${farmerId}
          LEFT JOIN LATERAL (
            SELECT u.full_name, u.phone
            FROM operator_schedule os
            JOIN app_user u ON u.id = os.operator_id
            WHERE os.booking_id = b.id AND os.kind = 'job' AND NOT os.is_cancelled
            ORDER BY os.starts_at ASC
            LIMIT 1
          ) op ON true
          WHERE b.farmer_id = ${farmerId} AND b.status <> 'cancelled'
          ORDER BY
            CASE b.status WHEN 'in_progress' THEN 0 WHEN 'scheduled' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END,
            CASE WHEN b.status = 'completed' THEN b.preferred_date END DESC,
            CASE WHEN b.status <> 'completed' THEN b.preferred_date END ASC,
            b.id DESC
          LIMIT 25`,
    ),
    typedRows<FarmerPortalData["summary"]>(
      db,
      sql`SELECT round(total_billed, 2)::text AS "totalBilled",
                 round(total_paid, 2)::text AS "totalPaid",
                 round(balance_due, 2)::text AS "balanceDue",
                 oldest_due_on::text AS "oldestDueOn"
          FROM farmer_balance
          WHERE farmer_id = ${farmerId}`,
    ),
    typedRows<{
      id: number;
      invoiceNo: string;
      issuedOn: string;
      dueOn: string;
      taxNote: string;
      totalAmount: string;
    }>(
      db,
      sql`SELECT i.id, i.invoice_no AS "invoiceNo", i.issued_on::text AS "issuedOn",
                 i.due_on::text AS "dueOn", i.tax_note AS "taxNote",
                 coalesce((SELECT round(sum(il.amount), 2)::text FROM invoice_line il WHERE il.invoice_id = i.id), '0.00') AS "totalAmount"
          FROM invoice i
          WHERE i.farmer_id = ${farmerId} AND NOT i.is_void
          ORDER BY i.issued_on DESC, i.id DESC
          LIMIT 20`,
    ),
    typedRows<PortalPayment>(
      db,
      sql`SELECT id, amount::text AS amount, method,
                 to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "receivedAt"
          FROM payment
          WHERE farmer_id = ${farmerId} AND cancelled_at IS NULL
          ORDER BY received_at DESC, id DESC
          LIMIT 20`,
    ),
  ]);

  const invoiceIds = invoiceRows.map((i) => i.id);
  const linesByInvoice = new Map<number, PortalInvoiceLine[]>();
  if (invoiceIds.length > 0) {
    const lineRows = await typedRows<PortalInvoiceLine & { invoiceId: number }>(
      db,
      sql`SELECT il.invoice_id AS "invoiceId", il.id, il.description,
                 trim_scale(il.quantity::numeric)::text AS quantity, il.unit,
                 il.rate::text AS rate, il.amount::text AS amount
          FROM invoice_line il
          JOIN invoice i ON i.id = il.invoice_id
          WHERE i.farmer_id = ${farmerId}
            AND il.invoice_id IN (${sql.join(invoiceIds.map((id) => sql`${id}`), sql`, `)})
          ORDER BY il.id ASC`,
    );
    for (const line of lineRows) {
      const list = linesByInvoice.get(line.invoiceId) ?? [];
      list.push({
        id: line.id,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        rate: line.rate,
        amount: line.amount,
      });
      linesByInvoice.set(line.invoiceId, list);
    }
  }

  const bookings: PortalBooking[] = bookingRows.map((row) => {
    const waitingForRain =
      row.status === "queued" &&
      row.serviceCode === "seed_drill" &&
      row.crop === "soybean" &&
      row.rainMm < SOWING_RAIN_MM;
    return {
      id: row.id,
      bookingCode: `DHR-${String(row.id).padStart(4, "0")}`,
      serviceName: row.serviceName,
      serviceNameHi: row.serviceNameHi,
      billingUnit: row.billingUnit,
      fieldLabel: row.fieldLabel,
      areaAcres: row.areaAcres,
      villageName: row.villageName,
      villageNameHi: row.villageNameHi,
      crop: row.crop,
      toolKind: row.toolKind,
      estimatedQuantity: row.estimatedQuantity,
      quotedRate: row.quotedRate,
      minimumCharge: row.minimumCharge,
      preferredDate: row.preferredDate,
      status: row.status,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      machines: row.machines ?? [],
      operatorName: row.operatorName,
      operatorPhone: row.operatorPhone,
      bookedByName: row.bookedByName,
      bookedByPhone: row.bookedByPhone,
      queuePosition: row.queuePosition,
      canChangeDate: Boolean(row.canChangeDate),
      steps: row.paid ? 6 : row.billed ? 5 : row.status === "completed" ? 4 : row.status === "queued" ? 2 : 3,
      waitingForRain,
      isRecent: row.isRecent,
      answer: row.answer,
      isRest: row.isRest,
      hasRest: row.hasRest,
      rainMm: waitingForRain ? Math.round(row.rainMm * 10) / 10 : null,
    };
  });

  const farmer = farmerRows[0];
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");

  return {
    farmer,
    asks: askRows,
    bookings,
    summary: summaryRows[0] ?? {
      totalBilled: "0.00",
      totalPaid: "0.00",
      balanceDue: "0.00",
      oldestDueOn: null,
    },
    invoices: invoiceRows.map((inv) => ({
      ...inv,
      lines: linesByInvoice.get(inv.id) ?? [],
    })),
    payments: paymentRows,
  };
}

/**
 * Lets a farmer change the preferred date of their own queued booking (before a time is assigned).
 * Keeps the agreed rate and queue timestamp, matching office updateBooking().
 */
export async function updateFarmerBookingDate(
  tx: Tx,
  farmerId: number,
  bookingId: number,
  preferredDate: string,
): Promise<{ id: number; preferredDate: string }> {
  const [booking] = await rows<{ id: number; status: string; preferredDate: string; started: boolean }>(
    tx,
    sql`SELECT b.id, b.status, b.preferred_date::text AS "preferredDate",
               EXISTS (SELECT 1 FROM job_card jc WHERE jc.booking_id = b.id) AS started
        FROM booking b
        WHERE b.id = ${bookingId} AND b.farmer_id = ${farmerId}
        FOR UPDATE OF b`,
  );
  if (!booking) throw new AppError(404, "NOT_FOUND", "That booking does not exist.");
  if (booking.status === "cancelled") throw new AppError(409, "ALREADY_CANCELLED", "That booking is cancelled.");
  if (booking.started || booking.status !== "queued") {
    throw new AppError(409, "USE_RESCHEDULE", "This booking has a time. Call the office to change it.");
  }
  if (preferredDate === booking.preferredDate) return { id: booking.id, preferredDate: booking.preferredDate };
  if (preferredDate < indiaDay(new Date())) {
    throw new AppError(400, "PAST_DATE", "Choose today or a later day.", { preferredDate: "Choose today or a later day" });
  }
  const [season] = await rows<{ id: number }>(
    tx,
    sql`SELECT id FROM season WHERE ${preferredDate}::date BETWEEN starts_on AND ends_on`,
  );
  if (!season) {
    throw new AppError(400, "NO_SEASON", "That date is outside every season.", { preferredDate: "Choose a date inside a season" });
  }
  await tx.execute(
    sql`UPDATE booking SET season_id = ${season.id}, preferred_date = ${preferredDate}::date
        WHERE id = ${bookingId} AND farmer_id = ${farmerId}`,
  );
  await tx.execute(
    sql`INSERT INTO audit_log (actor_id, action, entity, entity_id, details)
        VALUES (NULL, 'booking.edited', 'booking', ${bookingId}, ${JSON.stringify({
          by: "farmer_link",
          farmerId,
          from: booking.preferredDate,
          to: preferredDate,
        })}::jsonb)`,
  );
  return { id: booking.id, preferredDate };
}
