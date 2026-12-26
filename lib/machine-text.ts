import type { TFunction } from "i18next";
import type { MachineReason } from "@/shared/schemas/board";

/** The kind of machine in the reader's language. The key is the machine_type code: "Seed drill" is seed_drill. */
export const machineType = (t: TFunction, name: string): string => t(`machineType.${name.toLowerCase().replaceAll(" ", "_")}`, name);

/** Why machines cannot go. Those with the same reason share a line: "TR-01, TR-02: already booked then". */
export function reasonLines(t: TFunction, reasons: MachineReason[]): string[] {
  const codes = new Map<string, string[]>();
  for (const { code, why, hours, needs } of reasons) {
    const text = t(`board.why.${why}`, { hours, needs });
    codes.set(text, [...(codes.get(text) ?? []), code]);
  }
  return [...codes].map(([text, list]) => `${list.join(", ")}: ${text}`);
}
