import { publicApi, readId } from "@/server/api";
import { getDb, rows, sql } from "@/server/db";
import { readFarmerLink } from "@/server/farmers/link";
import { photoResponse } from "@/server/jobs/photos";
import { AppError } from "@/server/errors";

/** D6: Serves a finished-field job photo strictly scoped to the farmer owning the private link token. */
export const GET = publicApi(async (_request, context: { params: Promise<{ token: string; photoId: string }> }) => {
  const { token, photoId } = await context.params;
  const db = getDb();
  const farmer = await readFarmerLink(db, token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const id = await readId(Promise.resolve({ id: photoId }));
  const [photo] = await rows<{ photo_path: string }>(
    db,
    sql`SELECT p.photo_path
        FROM job_card_photo p
        JOIN job_card jc ON jc.id = p.job_card_id
        JOIN booking b ON b.id = jc.booking_id
        WHERE p.id = ${id} AND b.farmer_id = ${farmer.id}`,
  );
  if (!photo) throw new AppError(404, "NOT_FOUND", "Not found.");
  return photoResponse(photo.photo_path);
});
