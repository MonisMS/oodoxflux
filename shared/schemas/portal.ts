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
  cancelReason?: string | null;
  photos?: { id: number; url: string }[];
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
