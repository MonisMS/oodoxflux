import { ApiError } from "@/lib/api-client";
import type { Job } from "@/shared/schemas/jobs";

const LONGEST_SIDE = 1600;

/** Makes a phone photo small enough to send over a weak signal. */
async function shrink(file: File): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!image) throw new ApiError(400, "BAD_PHOTO", "This photo cannot be read. Take it again.");
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  if (!small) throw new ApiError(400, "BAD_PHOTO", "This photo cannot be read. Take it again.");
  return small;
}

export async function sendPhoto(jobId: number, file: File): Promise<Job> {
  const body = await shrink(file);
  const response = await fetch(`/api/jobs/${jobId}/photos`, { method: "POST", body, headers: { "Content-Type": "image/jpeg" } }).catch(() => {
    throw new ApiError(0, "NO_CONNECTION", "No connection.");
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error?.code ?? "SERVER_ERROR", data?.error?.message ?? "Something went wrong.");
  return data as Job;
}
