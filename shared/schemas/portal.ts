import { z } from "zod";

export type PortalBookingStatus = "queued" | "scheduled" | "in_progress" | "completed" | "cancelled";

export const farmerBookingDateSchema = z.object({
  preferredDate: z.iso.date({ error: "rates.errors.day" }),
});

export interface PortalFarmer {
  fullName: string;
  phone: string;
  villageName: string;
  villageNameHi: string | null;
}

/** How far a request has come: this many of the six steps are done. */
export const PROGRESS = ["asked", "checked", "timed", "worked", "billed", "paid"] as const;

/** Asked for, and not booked yet. */
export interface PortalAsk {
  id: number;
  serviceName: string | null;
  serviceNameHi: string | null;
  askedOn: string;
  preferredDate: string | null;
  status: "new" | "called_back" | "declined";
  /** Which one it is, when they asked for more than one of the same machine. */
  part: { machine: number; machines: number } | null;
}

export interface PortalBooking {
  id: number;
  bookingCode: string;
  serviceName: string;
  serviceNameHi: string;
  billingUnit: "hour" | "acre" | "day";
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
  status: PortalBookingStatus;
  startsAt: string | null;
  endsAt: string | null;
  /** When the first machine sets off, by the plan. */
  leavesAt: string | null;
  /** When the operator pressed Start. */
  startedAt: string | null;
  machines: string[];
  operatorName: string | null;
  operatorPhone: string | null;
  bookedByName: string | null;
  bookedByPhone: string | null;
  queuePosition: number | null;
  /** Its list on the public queue page. */
  queueList: string;
  canChangeDate: boolean;
  /** How many of the PROGRESS steps are done. */
  steps: number;
  waitingForRain: boolean;
  rainMm: number | null;
  /** Finished machine work stays with the current bookings until a week after its bill. */
  isRecent: boolean;
  /** The farmer's word on finished work, which the bill waits for. Null before the work ends and once it is billed. */
  answer: "waiting" | "disputed" | "agreed" | null;
  /** The rest of a field where the machine broke down, and the part before it. */
  isRest: boolean;
  hasRest: boolean;
  cancelReason: string | null;
  /** Of the finished field. */
  photoIds: number[];
}

export interface PortalInvoiceLine {
  id: number;
  description: string;
  quantity: string;
  unit: string;
  rate: string;
  amount: string;
}

export interface PortalInvoice {
  id: number;
  invoiceNo: string;
  issuedOn: string;
  dueOn: string;
  taxNote: string;
  totalAmount: string;
  /** How much of this bill is paid. Payments clear the oldest bill first. */
  paid: string;
  lines: PortalInvoiceLine[];
}

export interface PortalPayment {
  id: number;
  amount: string;
  method: string;
  receivedAt: string;
}

export interface FarmerPortalData {
  farmer: PortalFarmer;
  asks: PortalAsk[];
  bookings: PortalBooking[];
  summary: {
    totalBilled: string;
    totalPaid: string;
    balanceDue: string;
    oldestDueOn: string | null;
  };
  invoices: PortalInvoice[];
  payments: PortalPayment[];
}

/** A finished job as its farmer sees it, to say yes or no to. */
export interface FarmerJob {
  id: number;
  serviceName: string;
  serviceNameHi: string | null;
  fieldLabel: string | null;
  machineCode: string;
  startsAt: string;
  acres: string;
  hourMeterStart: string;
  hourMeterEnd: string;
  stuckMinutes: number;
  stuckReason: string | null;
  /** They said something is wrong, and the office is checking. */
  disputed: boolean;
  settled: { reason: string; changed: boolean } | null;
  photos: { id: number; url: string }[];
}

/** For the farmer's form that asks for a machine. */
export interface AskOptions {
  services: { id: number; code: string; name: string; nameHi: string; billingUnit: "hour" | "acre" | "day"; isTakeHome: boolean; tools: Record<string, number>; /** The most machines of this kind to ask for. */ most: number }[];
  fields: { id: number; label: string; acres: string; acresPerBigha: string }[];
  today: string;
  last: string;
}
