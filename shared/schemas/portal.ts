export type PortalBookingStatus = "queued" | "scheduled" | "in_progress" | "completed" | "cancelled";

export interface PortalBooking {
  id: number;
  bookingCode: string;
  serviceName: string;
  serviceNameHi: string;
  fieldLabel: string | null;
  areaAcres: string | null;
  villageName: string;
  villageNameHi: string | null;
  crop: string | null;
  preferredDate: string;
  status: PortalBookingStatus;
  startsAt: string | null;
  endsAt: string | null;
  operatorName: string | null;
  operatorPhone: string | null;
  queuePosition: number | null;
  waitingForRain: boolean;
  rainMm: number | null;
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
  lines: PortalInvoiceLine[];
}

export interface PortalPayment {
  id: number;
  amount: string;
  method: string;
  receivedAt: string;
}

export interface FarmerPortalData {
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
  services: { id: number; name: string; nameHi: string; isTakeHome: boolean }[];
  fields: { id: number; label: string; acres: string }[];
  /** Asked before, and not booked yet. */
  open: { id: number; name: string; nameHi: string; day: string }[];
  today: string;
  last: string;
}
