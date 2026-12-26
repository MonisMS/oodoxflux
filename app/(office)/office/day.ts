"use client";
import { useQuery } from "@tanstack/react-query";
import { call } from "@/lib/api-client";
import type { DaySchedule } from "@/shared/schemas/board";

/** Today on the board, shared by the machines and the jobs on the office home. */
export const useDay = (today: string) =>
  useQuery({ queryKey: ["board", "day", today], queryFn: () => call<DaySchedule>(`/api/schedule?date=${today}`), refetchInterval: 30_000 });

/** When work starts in the field. The block also holds the drive before it. */
export const workStart = (block: DaySchedule["machineBlocks"][number]) => Date.parse(block.startsAt) + block.travelMinutes * 60_000;
