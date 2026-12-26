export type PublicQueueReason =
  | "waiting_for_machine"
  | "waiting_for_rain"
  | "booked_for_date"
  | "moved_by_rain"
  | "moved_by_breakdown"
  | "moved_by_leave";

export interface PublicQueueFilterOption {
  key: string; // e.g. "service:1", "tool:battery_sprayer", "tool:water_pump"
  serviceId: number;
  toolKind: "battery_sprayer" | "water_pump" | null;
  label: string;
  labelHi: string;
}

export interface PublicQueueEntry {
  position: number | null;
  bookingCode: string;
  villageName: string;
  villageNameHi: string | null;
  preferredDate: string;
  scheduledAt: string | null;
  status: "queued" | "scheduled";
  reason: PublicQueueReason;
  rainMm: number | null;
  movedUp: boolean;
  movedUpReason: string | null;
}

export interface PublicQueueData {
  filters: PublicQueueFilterOption[];
  activeFilter: string;
  entries: PublicQueueEntry[];
  updatedAt: string;
}
