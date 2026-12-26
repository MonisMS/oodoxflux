/** What the board's APIs send. */
export type BoardBlock = {
  id: number;
  kind: "job" | "service" | "breakdown" | "leave";
  bookingId: number | null;
  status: "queued" | "scheduled" | "in_progress" | "completed" | "cancelled" | null;
  serviceName: string | null; serviceNameHi: string | null; farmerName: string | null; villageName: string | null; villageNameHi: string | null;
  /** Departure: the drive to the field is inside the block. */
  startsAt: string;
  endsAt: string;
  note: string | null;
};
export type DaySchedule = {
  day: string;
  machines: { id: number; code: string; type: string; status: "available" | "under_repair"; hoursLeft: number | null }[];
  operators: { id: number; name: string; phone: string }[];
  machineBlocks: (BoardBlock & { machineId: number; travelMinutes: number })[];
  operatorBlocks: (BoardBlock & { operatorId: number })[];
};
export type QueueRow = {
  bookingId: number; serviceId: number; serviceName: string; serviceNameHi: string | null; toolKind: "battery_sprayer" | "water_pump" | null;
  position: number; farmerId: number; farmerName: string; farmerPhone: string; villageId: number; villageName: string; villageNameHi: string | null;
  crop: "soybean" | "wheat" | "other" | null; quantity: string; unit: "hour" | "acre" | "day";
  /** Null for take-home tools, which get no time on the board. */
  suggestedHours: number | null;
  /** The same without the limit of 12 hours a day. */
  fullHours: number | null;
  preferredDate: string; queuedAt: string; priority: number; overrideReason: string | null;
};
/** Why a machine cannot do a job. The words are in the locale files, under board.why. */
export type MachineReason = {
  code: string;
  why: "overdue" | "hours" | "repair" | "booked" | "workshop" | "drive" | "kind";
  /** Engine hours overdue, or left before the service. */
  hours?: number;
  /** Hours the job needs. */
  needs?: number;
};
export type Availability = {
  needs: { name: string; quantity: number; options: { machineId: number; code: string; travelMinutes: number; hoursLeft: number | null }[]; busy: MachineReason[] }[];
  operators: { operatorId: number; name: string }[];
  /** What the app would choose. Null when something is missing. */
  pick: { machines: { machineId: number; code: string; travelMinutes: number }[]; operatorId: number | null; departure: number } | null;
};
/** One booking on the board, with what is needed to move it. */
export type BoardBooking = {
  id: number; status: "queued" | "scheduled" | "in_progress" | "completed" | "cancelled";
  serviceId: number; serviceName: string; serviceNameHi: string | null; villageId: number; villageName: string; villageNameHi: string | null;
  farmerId: number; farmerName: string; farmerPhone: string; fieldLabel: string | null; acres: string | null; crop: QueueRow["crop"];
  /** What staff wrote for the operator. */
  note: string | null;
  /** When work starts in the field, after the drive. */
  startsAt: string | null;
  endsAt: string | null;
  machines: { id: number; code: string; typeName: string }[];
  operator: { id: number; name: string; phone: string } | null;
  /** False once work has started, or when it is finished or cancelled. */
  canChange: boolean;
};
