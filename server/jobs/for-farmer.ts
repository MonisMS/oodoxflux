import "server-only";
import { rows, sql, type Db } from "../db";
import { getJob } from "./index";
import type { FarmerJob } from "@/shared/schemas/portal";

/** Finished jobs that wait for this farmer's yes or no, and the ones the office is checking for them. */
export async function jobsToAnswer(db: Db, farmerId: number, token: string): Promise<FarmerJob[]> {
  const waiting = await rows<{ id: number }>(
    db,
    sql`SELECT b.id FROM booking b JOIN job_card jc ON jc.booking_id = b.id
        WHERE b.farmer_id = ${farmerId} AND b.status <> 'cancelled' AND jc.ended_at IS NOT NULL AND jc.farmer_confirmed_at IS NULL
          AND EXISTS (SELECT 1 FROM job_card_photo p WHERE p.job_card_id = jc.id)
        ORDER BY jc.ended_at DESC LIMIT 5`,
  );
  const jobs: FarmerJob[] = [];
  for (const { id } of waiting) {
    // Only what the farmer is asked about: not the diesel or the office's notes.
    const job = await getJob(db, id, { farmerId });
    jobs.push({
      id, serviceName: job.serviceName, serviceNameHi: job.serviceNameHi, fieldLabel: job.fieldLabel, machineCode: job.machineCode, startsAt: job.startsAt,
      acres: job.acres!, hourMeterStart: job.hourMeterStart!, hourMeterEnd: job.hourMeterEnd!, stuckMinutes: job.stuckMinutes ?? 0, stuckReason: job.stuckReason,
      disputed: job.stage === "disputed", settled: job.settled,
      photos: job.photos.map((photo) => ({ id: photo.id, url: `/api/f/${token}/jobs/${id}/photos/${photo.id}` })),
    });
  }
  return jobs;
}
